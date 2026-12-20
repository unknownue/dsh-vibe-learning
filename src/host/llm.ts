import type { ResolvedConfig } from "./types";

/** The model route one call runs on. */
export interface ModelRoute {
  provider: string;
  model: string;
  reasoningEffort?: string;
}

/** One failed tutor call, with the code the page already knows how to show. */
export class LlmCallError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "LlmCallError";
    this.code = code;
  }
}

interface StreamChunkLike {
  readonly type?: string;
  readonly text?: unknown;
  readonly block?: { readonly type?: string; readonly text?: unknown };
  readonly reason?: {
    readonly kind?: string;
    readonly failure?: { readonly message?: string; readonly code?: string; readonly status?: number };
  };
}

interface PreparedCallLike {
  readonly config: Record<string, unknown>;
  stream(options: Record<string, unknown>): AsyncIterable<unknown>;
}

interface LlmFace {
  prepareCall(
    config: Record<string, unknown>,
    signal?: AbortSignal,
    configure?: (controls: Record<string, unknown>, model: unknown) => Record<string, unknown>,
  ): Promise<PreparedCallLike>;
}

/**
 * A Host context carrying only the seams this module reaches for.
 *
 * Services are read through `ctx.get(name, false)`, never as `ctx.llm`: Cordis
 * throws `cannot get property "llm" without inject` on a context that did not
 * declare the dependency, and this row deliberately injects only `webServer`
 * (the other seams are optional in a bare composition).
 */
export interface LlmHost {
  get?(name: string, strict?: boolean): unknown;
}

function llmOf(host: LlmHost): LlmFace {
  const llm = host.get?.("llm", false) as LlmFace | undefined;
  if (!llm || typeof llm.prepareCall !== "function") {
    throw new LlmCallError("no_llm", "ctx.llm is not available in this composition");
  }
  return llm;
}

/**
 * Resolve the call route: the row's explicit provider/model, otherwise the
 * current agent default selection.
 */
export function resolveRoute(
  host: LlmHost,
  config: Pick<ResolvedConfig, "provider" | "model" | "reasoningEffort">,
): ModelRoute {
  if (config.provider !== "" && config.model !== "") {
    return {
      provider: config.provider,
      model: config.model,
      ...(config.reasoningEffort === "" ? {} : { reasoningEffort: config.reasoningEffort }),
    };
  }
  const selector = host.get?.("agentDefaultModel", false) as { currentSelection?: () => Record<string, unknown> } | undefined;
  const selection = typeof selector?.currentSelection === "function" ? selector.currentSelection() : undefined;
  const provider = typeof selection?.provider === "string" ? selection.provider : "";
  const model = typeof selection?.model === "string" ? selection.model : "";
  if (provider === "" || model === "") {
    throw new LlmCallError("no_model", "no model is configured and the agent default selection is empty");
  }
  const effort = config.reasoningEffort;
  // Deliberately NOT inheriting the session's reasoning effort: a tutor answer is
  // not an agent turn, and "max" effort can spend the whole output budget on
  // reasoning before the first answer token (observed with deepseek-flash). An
  // explicit row setting still wins.
  return { provider, model, ...(effort === "" ? {} : { reasoningEffort: effort }) };
}

/** Map a thrown model failure onto the page's error vocabulary. */
export function errorCodeOf(error: unknown): string {
  if (error instanceof LlmCallError) return error.code;
  const record = (error ?? {}) as Record<string, unknown>;
  const code = String(record.code ?? "");
  const status = Number(record.status ?? NaN);
  const message = String(record.message ?? error ?? "");
  if (status === 429 || status === 529 || /rate.?limit|usage limit|overloaded|429|529/i.test(`${code} ${message}`)) {
    return "rate_limited";
  }
  if (/ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|fetch failed|network|socket hang up/i.test(`${code} ${message}`)) {
    return "network";
  }
  if (/prompt is too long|too long|context length|context window/i.test(`${code} ${message}`)) return "prompt_too_large";
  if (/not logged in|\/login|auth|credential|api key|401|403/i.test(`${code} ${message}`)) return "session_expired";
  return "upstream_error";
}

function failureCode(reason: { kind?: string; failure?: { message?: string; code?: string; status?: number } }): string {
  if (reason.kind === "aborted") return "cancelled";
  return errorCodeOf({ code: reason.failure?.code, status: reason.failure?.status, message: reason.failure?.message });
}

function combinedSignal(
  signal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; timedOut: () => boolean } {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal === undefined ? timeout : AbortSignal.any([signal, timeout]);
  return { signal: combined, timedOut: () => timeout.aborted };
}

export interface CallInput {
  host: LlmHost;
  config: ResolvedConfig;
  system: string;
  prompt: string;
  /** One-call route chosen in the page (model selector); falls back to the configured / agent default. */
  route?: ModelRoute;
  signal?: AbortSignal;
  /** Optional one-line trace of the raw chunk shapes, for diagnosing adapters. */
  trace?: (line: string) => void;
}

export interface CallResult {
  text: string;
  model: string;
  route: ModelRoute;
}

async function runStream(input: CallInput, onDelta?: (delta: string) => void): Promise<CallResult> {
  const route = input.route ?? resolveRoute(input.host, input.config);
  const llm = llmOf(input.host);
  const { signal, timedOut } = combinedSignal(input.signal, input.config.timeoutMs);
  const callConfig: Record<string, unknown> = {
    provider: route.provider,
    model: route.model,
    maxTokens: input.config.maxTokens,
    ...(route.reasoningEffort === undefined ? {} : { reasoningEffort: route.reasoningEffort }),
  };

  let text = "";
  // Some adapters report a whole text block instead of token deltas. Keep both:
  // the page streams only what arrived as deltas, and a late block is delivered
  // once at the end so the answer is never silently empty.
  let deltaText = "";
  let blockText = "";
  let traced = 0;
  let finishKind = "";
  try {
    const call = await llm.prepareCall(callConfig, signal);
    const stream = call.stream({
      ...call.config,
      messages: [{ role: "user", content: [{ type: "text", text: input.prompt }] }],
      system: input.system,
      signal,
      purpose: "vibe-learning",
    });
    for await (const raw of stream) {
      const chunk = raw as StreamChunkLike;
      if (input.trace !== undefined && traced < 8) {
        traced += 1;
        input.trace(`chunk ${chunk.type ?? "?"}${chunk.block?.type === undefined ? "" : ` block=${chunk.block.type}`}${chunk.text === undefined ? "" : ` text=${JSON.stringify(String(chunk.text).slice(0, 40))}`}`);
      }
      if (chunk.type === "text-delta") {
        const delta = String(chunk.text ?? "");
        deltaText += delta;
        if (onDelta !== undefined && delta !== "") onDelta(delta);
      } else if (chunk.type === "block-end") {
        if (chunk.block?.type === "text" && typeof chunk.block.text === "string") {
          blockText += chunk.block.text;
        }
      } else if (chunk.type === "finish") {
        const kind = chunk.reason?.kind;
        finishKind = kind ?? "";
        input.trace?.(`finish ${finishKind}${text === "" && blockText === "" ? " (no text)" : ""}`);
        if (kind === "error" || kind === "aborted") {
          throw new LlmCallError(failureCode(chunk.reason ?? {}), String(chunk.reason?.failure?.message ?? kind));
        }
      }
    }
  } catch (error) {
    if (error instanceof LlmCallError) throw error;
    if (input.signal?.aborted === true) throw new LlmCallError("cancelled", "the learner stopped the answer");
    if (timedOut()) throw new LlmCallError("upstream_error", `the model call timed out after ${input.config.timeoutMs} ms`);
    throw new LlmCallError(errorCodeOf(error), String((error as Error)?.message ?? error));
  }
  text = deltaText;
  if (text === "" && blockText !== "") {
    text = blockText;
    onDelta?.(blockText);
  }
  if (text === "" && finishKind === "max-tokens") {
    throw new LlmCallError(
      "upstream_error",
      "the model spent the whole token budget before writing an answer; raise maxTokens or set a lower reasoningEffort",
    );
  }
  return { text, model: route.model, route };
}

/** Stream one tutor call, forwarding token deltas as they arrive. */
export function streamAnswer(input: CallInput, onDelta: (delta: string) => void): Promise<CallResult> {
  return runStream(input, onDelta);
}

/** Run one tutor call and return the whole text (topic preparation). */
export function completeText(input: CallInput): Promise<CallResult> {
  return runStream(input);
}
