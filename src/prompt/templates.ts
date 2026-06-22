/**
 * Prompt templates for inline completion and NES
 */

export interface ContextInfo {
    language: string;
    fileName: string;
    prefix: string;
    suffix: string;
    codeWindow: string;
    editHistory: string;
    fileContent: string;
}

/**
 * Build inline completion prompt (simple, fast)
 * Only uses nearby lines for context to keep prompt short
 */
export function buildInlineCompletionPrompt(ctx: ContextInfo): string {
    // Only use the code window (nearby lines), not the entire file
    return `Complete the code. Output ONLY the new code to insert, 1-2 lines. No markdown, no explanation.

\`\`\`${ctx.language}
${ctx.codeWindow}<|cursor|>
\`\`\``;
}

/**
 * Build Next Edit Suggestion prompt (same as inline for now)
 */
export function buildNextEditPrompt(ctx: ContextInfo): string {
    return buildInlineCompletionPrompt(ctx);
}
