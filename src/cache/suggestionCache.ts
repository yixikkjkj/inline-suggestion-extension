import * as vscode from "vscode";

interface CacheEntry {
    result: vscode.InlineCompletionItem[];
    timestamp: number;
}

/**
 * Cache for inline completion suggestions
 * Prevents duplicate requests for the same position
 */
export class SuggestionCache {
    private cache: Map<string, CacheEntry> = new Map();
    private readonly TTL = 30_000; // 30 seconds

    get(
        doc: vscode.TextDocument,
        pos: vscode.Position,
    ): vscode.InlineCompletionItem[] | undefined {
        const key = this.makeKey(doc, pos);
        const entry = this.cache.get(key);
        if (entry && Date.now() - entry.timestamp < this.TTL) {
            return entry.result;
        }
        this.cache.delete(key);
        return undefined;
    }

    set(
        doc: vscode.TextDocument,
        pos: vscode.Position,
        items: vscode.InlineCompletionItem[],
    ): void {
        const key = this.makeKey(doc, pos);
        this.cache.set(key, { result: items, timestamp: Date.now() });
    }

    clear(): void {
        this.cache.clear();
    }

    private makeKey(doc: vscode.TextDocument, pos: vscode.Position): string {
        return `${doc.uri.toString()}:${doc.version}:${pos.line}:${pos.character}`;
    }
}
