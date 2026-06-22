import * as vscode from "vscode";

/**
 * Parse LLM response to extract edit suggestions
 */
export class ResponseParser {
    /**
     * Parse the response and create InlineCompletionItem(s)
     */
    async parse(
        response: vscode.LanguageModelChatResponse,
        document: vscode.TextDocument,
        position: vscode.Position,
    ): Promise<vscode.InlineCompletionItem[]> {
        let fullText = "";

        // Collect all text from stream
        for await (const chunk of response.stream) {
            if (chunk instanceof vscode.LanguageModelTextPart) {
                fullText += chunk.value;
            }
        }

        console.log(
            `[InlineSuggest] Raw response (${fullText.length} chars): "${fullText.substring(0, 500)}"`,
        );

        // Strip markdown code fences
        const cleaned = this.stripCodeFences(fullText);

        // Check for NO_CHANGE
        if (cleaned.trim() === "<NO_CHANGE>") {
            console.log(
                "[InlineSuggest] Response is <NO_CHANGE>, returning empty",
            );
            return [];
        }

        // Try to extract EDIT content
        const editContent = this.extractEditContent(cleaned);
        if (editContent) {
            console.log(
                `[InlineSuggest] Extracted EDIT content: "${editContent.substring(0, 200)}"`,
            );
            return [
                new vscode.InlineCompletionItem(
                    editContent,
                    new vscode.Range(position, position),
                ),
            ];
        }

        // Use cleaned text as completion
        const trimmed = cleaned.trim();
        if (trimmed && trimmed !== "<NO_CHANGE>") {
            console.log(
                `[InlineSuggest] Using cleaned text as suggestion: "${trimmed.substring(0, 200)}"`,
            );
            return [
                new vscode.InlineCompletionItem(
                    trimmed,
                    new vscode.Range(position, position),
                ),
            ];
        }

        console.log("[InlineSuggest] No usable content in response");
        return [];
    }

    /**
     * Strip markdown code fences from response
     * ```typescript ... ``` → ...
     * ``` ... ``` → ...
     */
    private stripCodeFences(text: string): string {
        const fenceMatch = text.match(/^```(?:\w+)?\s*\n?([\s\S]*?)\n?\s*```$/);
        if (fenceMatch) {
            return fenceMatch[1]; // Don't trim - preserve indentation
        }
        return text;
    }

    /**
     * Extract content between <EDIT> and </EDIT> tags
     */
    private extractEditContent(text: string): string | undefined {
        const editMatch = text.match(/<EDIT>([\s\S]*?)<\/EDIT>/);
        if (editMatch) {
            return editMatch[1].trim();
        }
        return undefined;
    }
}
