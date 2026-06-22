import * as vscode from "vscode";
import { selectModel } from "../settings/configuration";
import { ContextCollector } from "../prompt/contextCollector";
import { buildInlineCompletionPrompt } from "../prompt/templates";
import { ResponseParser } from "../parser/responseParser";
import { SuggestionCache } from "../cache/suggestionCache";

/**
 * Inline Completion Provider
 * Provides ghost text suggestions using BYOK models
 */
export class InlineSuggestProvider
    implements vscode.InlineCompletionItemProvider
{
    private contextCollector = new ContextCollector();
    private responseParser = new ResponseParser();
    private cache = new SuggestionCache();

    async provideInlineCompletionItems(
        document: vscode.TextDocument,
        position: vscode.Position,
        context: vscode.InlineCompletionContext,
        token: vscode.CancellationToken,
    ): Promise<vscode.InlineCompletionItem[]> {
        // VS Code automatically cancels previous requests via `token`
        if (token.isCancellationRequested) {
            return [];
        }

        console.log(
            `[InlineSuggest] triggered at ${document.fileName}:${position.line}:${position.character}`,
        );

        // 1. Check cache
        const cached = this.cache.get(document, position);
        if (cached) {
            console.log("[InlineSuggest] Returning cached suggestion");
            return cached;
        }

        // 2. Collect context (only nearby lines)
        const ctx = this.contextCollector.collect(document, position);
        console.log(`[InlineSuggest] Context: ${ctx.codeWindow.length} chars`);

        // 3. Build simple prompt
        const promptText = buildInlineCompletionPrompt(ctx);
        console.log(`[InlineSuggest] Prompt: ${promptText.length} chars`);

        const messages = [vscode.LanguageModelChatMessage.User(promptText)];

        // 4. Get model
        const model = await selectModel();
        if (!model) {
            console.warn("[InlineSuggest] No model available");
            return [];
        }
        console.log(`[InlineSuggest] Model: ${model.name}`);

        try {
            // 5. Send request
            const response = await model.sendRequest(messages, {}, token);

            // 6. Parse response
            const suggestions = await this.responseParser.parse(
                response,
                document,
                position,
            );
            console.log(
                `[InlineSuggest] Got ${suggestions.length} suggestion(s)`,
            );

            // Debug: show suggestion in notification
            if (suggestions.length > 0) {
                const text =
                    typeof suggestions[0].insertText === "string"
                        ? suggestions[0].insertText
                        : suggestions[0].insertText.value;
                vscode.window.showInformationMessage(
                    `[InlineSuggest] Suggestion: "${text.substring(0, 80)}"`,
                );
            }

            return suggestions;
        } catch (error) {
            console.error("[InlineSuggest] Error:", error);
            return [];
        }
    }
}
