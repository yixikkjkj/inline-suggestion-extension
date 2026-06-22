# Inline Suggest Extension 实现计划

## 一、项目概述

开发一个 VS Code 扩展，通过 InlineCompletionItemProvider 使用用户已注册到 VS Code 的 BYOK 模型，提供行内补全和 Next Edit Suggestions (NES) 功能。

### 核心特性
- 行内代码补全（Ghost Text）
- Next Edit Suggestions（预测下一步编辑）
- 通过 `vscode.lm.selectChatModels` 使用用户 BYOK 模型
- 模型选择器命令（从已注册模型中选择）

---

## 二、架构设计

```
┌─────────────────────────────────────────────────────────────┐
│                    VS Code Extension Host                    │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │  InlineCompletionItemProvider                        │   │
│  │                                                      │   │
│  │  - 行内补全 (Inline Completion)                      │   │
│  │  - NES 预测 (Next Edit Suggestions)                  │   │
│  └────────────────────────┬────────────────────────────┘   │
│                           │                                 │
│         vscode.lm.selectChatModels({ vendor, family })      │
│                           │                                 │
│  ┌────────────────────────▼────────────────────────────┐   │
│  │  用户 BYOK 模型（已注册到 VS Code）                    │   │
│  │  OpenAI / Anthropic / Ollama / 自定义端点            │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │  PromptBuilder                                      │   │
│  │  - buildInlineCompletionPrompt()                    │   │
│  │  - buildNextEditPrompt()                            │   │
│  │  - 上下文裁剪、Token 预算                            │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │  Commands & Settings                                │   │
│  │  - inlineSuggest.selectModel                        │   │
│  │  - 配置: NES开关、上下文行数                          │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

---

## 三、文件结构

```
inline-suggest-extension/
├── src/
│   ├── extension.ts                  # 入口，注册所有组件
│   │
│   ├── provider/
│   │   ├── inlineCompletionProvider.ts   # InlineCompletionItemProvider
│   │   └── nesTriggerLogic.ts           # NES 触发逻辑（冷却、条件判断）
│   │
│   ├── prompt/
│   │   ├── promptBuilder.ts              # 提示词构建器
│   │   ├── contextCollector.ts           # 上下文收集（光标附近代码、编辑历史）
│   │   └── templates.ts                  # 提示词模板
│   │
│   ├── parser/
│   │   └── responseParser.ts             # 响应解析（提取 <EDIT>/<NO_CHANGE>）
│   │
│   ├── cache/
│   │   └── suggestionCache.ts            # 建议缓存
│   │
│   ├── commands/
│   │   └── selectModel.ts                # 模型选择器命令
│   │
│   └── settings/
│       └── configuration.ts              # 配置读取
│
├── package.json                    # 扩展清单
├── tsconfig.json
└── README.md
```

---

## 四、实现步骤

### Phase 1: 项目骨架

**任务：**
1. 初始化项目（`npm init`、TypeScript 配置）
2. 编写 `package.json`（activationEvents、contributes）
3. 创建 `extension.ts` 入口

**`package.json` 关键配置：**
```json
{
  "name": "inline-suggest-extension",
  "displayName": "Inline Suggest",
  "version": "0.1.0",
  "engines": { "vscode": "^1.90.0" },
  "activationEvents": [],
  "main": "./out/extension.js",
  "contributes": {
    "commands": [
      {
        "command": "inlineSuggest.selectModel",
        "title": "Inline Suggest: Select Model"
      }
    ],
    "configuration": {
      "title": "Inline Suggest",
      "properties": {
        "inlineSuggest.model.vendor": {
          "type": "string",
          "default": "",
          "description": "首选模型 vendor（留空则使用所有可用模型）"
        },
        "inlineSuggest.model.family": {
          "type": "string",
          "default": "",
          "description": "首选模型 family（如 gpt-4o、claude-3-5-sonnet，留空不限）"
        },
        "inlineSuggest.model.id": {
          "type": "string",
          "default": "",
          "description": "指定模型 ID（精确匹配，优先级高于 vendor/family，留空则自动选择）"
        },
        "inlineSuggest.nes.enabled": {
          "type": "boolean",
          "default": true,
          "description": "启用 Next Edit Suggestions"
        },
        "inlineSuggest.context.maxLines": {
          "type": "number",
          "default": 50,
          "minimum": 10,
          "maximum": 200,
          "description": "上下文最大行数（光标前后各取一半）"
        }
      }
    }
  }
}
```

---

### Phase 2: 模型选择与调用

**目标：** 通过 `vscode.lm.selectChatModels` 使用用户已注册到 VS Code 的 BYOK 模型。

**模型选择逻辑：**
```typescript
// src/settings/configuration.ts
export async function selectModel(): Promise<vscode.LanguageModelChat | undefined> {
    const config = vscode.workspace.getConfiguration('inlineSuggest');
    const modelId = config.get<string>('model.id', '');
    const vendor = config.get<string>('model.vendor', '');
    const family = config.get<string>('model.family', '');

    // 优先使用 model.id 精确匹配
    if (modelId) {
        const models = await vscode.lm.selectChatModels({ id: modelId });
        if (models.length > 0) return models[0];
    }

    // 降级到 vendor/family 模糊匹配
    const selector: vscode.LanguageModelChatSelector = {};
    if (vendor) selector.vendor = vendor;
    if (family) selector.family = family;

    const models = await vscode.lm.selectChatModels(selector);
    return models[0]; // 返回第一个匹配的模型
}
```

**发送请求：**
```typescript
// 在 InlineCompletionProvider 中使用
const model = await selectModel();
if (!model) {
    vscode.window.showWarningMessage('Inline Suggest: No model available. Please configure a BYOK model.');
    return [];
}

const response = await model.sendRequest(messages, {}, token);

// 流式读取响应
for await (const chunk of response.stream) {
    if (chunk instanceof vscode.LanguageModelTextPart) {
        // 处理文本片段
    }
}
```

---

### Phase 3: Inline Completion Provider

**目标：** 实现行内补全和 NES 的核心逻辑。

**触发流程：**
```
用户输入 → InlineCompletionProvider.provideInlineCompletionItems()
         → 构建提示词（上下文 + 代码窗口）
         → 通过 vscode.lm 获取 BYOK 模型
         → 发送请求，解析响应
         → 返回 InlineCompletionItem
```

**NES 触发流程：**
```
用户编辑/移动光标 → 分析编辑历史
                 → 判断是否需要跳转
                 → 构建 NES 提示词
                 → 获取建议（可能指向其他行/文件）
                 → 返回带 range 的 InlineCompletionItem
```

**核心代码结构：**
```typescript
// src/provider/inlineCompletionProvider.ts
export class InlineSuggestProvider implements vscode.InlineCompletionItemProvider {
    private nesTriggerLogic = new NESTriggerLogic();

    constructor() {
        // 监听文档变化，更新编辑时间戳
        vscode.workspace.onDidChangeTextDocument(e => {
            this.nesTriggerLogic.onDocumentEdit(e.document);
        });
    }

    async provideInlineCompletionItems(
        document: vscode.TextDocument,
        position: vscode.Position,
        context: vscode.InlineCompletionContext,
        token: vscode.CancellationToken
    ): Promise<vscode.InlineCompletionItem[]> {

        // 1. 检查缓存
        const cached = this.cache.get(document, position);
        if (cached) return cached;

        // 2. 收集上下文
        const ctx = this.contextCollector.collect(document, position);

        // 3. 判断是行内补全还是 NES
        const isNES = this.nesTriggerLogic.shouldTriggerNES(document, position, context);
```

### shouldTriggerNES 实现方案

参考 Copilot 的 `InlineEditTriggerer` 和 `InlineCompletionsController`，NES 触发需要满足多个条件。

**Copilot 的 NES 触发核心逻辑：**
1. **编辑时间窗口**：用户编辑后 10 秒内有效
2. **拒绝冷却**：用户拒绝建议后 5 秒内不再触发
3. **同行冷却**：同一行 5 秒内不重复触发
4. **光标状态**：必须是空选择（非选区）
5. **触发类型**：仅自动触发（用户输入时），手动触发走普通补全

**我们的实现：**

```typescript
// src/provider/nesTriggerLogic.ts
export class NESTriggerLogic {
    // 冷却时间常量（毫秒）
    private static readonly REJECTION_COOLDOWN = 5000;    // 拒绝后冷却
    private static readonly SAME_LINE_COOLDOWN = 5000;    // 同一行冷却
    private static readonly EDIT_TIME_LIMIT = 10000;      // 编辑后有效时间

    // 状态追踪
    private lastEditTimestamp: number = 0;
    private lastRejectionTimestamp: number = 0;
    private lineNumberTriggers: Map<string, Map<number, number>> = new Map();

    /**
     * 判断是否应该触发 NES
     *
     * 触发条件（全部满足）：
     * 1. NES 功能已启用
     * 2. 光标是空选择（没有选中文本）
     * 3. 不是多选状态
     * 4. 最近有文本编辑（10秒内）
     * 5. 不在拒绝冷却期内（5秒）
     * 6. 不在同一行冷却期内（5秒）
     */
    shouldTriggerNES(
        document: vscode.TextDocument,
        position: vscode.Position,
        context: vscode.InlineCompletionContext
    ): boolean {
        // 1. 检查 NES 是否启用
        const config = vscode.workspace.getConfiguration('inlineSuggest');
        if (!config.get<boolean>('nes.enabled', true)) {
            return false;
        }

        // 2. 检查是否是自动触发（NES 通常在自动触发时工作）
        if (context.triggerKind !== vscode.InlineCompletionTriggerKind.Automatic) {
            return false;
        }

        // 3. 检查拒绝冷却期
        if (this.isWithinRejectionCooldown()) {
            return false;
        }

        // 4. 检查是否有最近的编辑
        if (!this.hasRecentEdit()) {
            return false;
        }

        // 5. 检查同一行冷却期
        if (this.isSameLineCooldownActive(document, position)) {
            return false;
        }

        return true;
    }

    private isWithinRejectionCooldown(): boolean {
        return (Date.now() - this.lastRejectionTimestamp) < NESTriggerLogic.REJECTION_COOLDOWN;
    }

    private hasRecentEdit(): boolean {
        return (Date.now() - this.lastEditTimestamp) < NESTriggerLogic.EDIT_TIME_LIMIT;
    }

    private isSameLineCooldownActive(
        document: vscode.TextDocument,
        position: vscode.Position
    ): boolean {
        const docKey = document.uri.toString();
        const lineTriggers = this.lineNumberTriggers.get(docKey);
        if (!lineTriggers) return false;

        const lastTriggerTime = lineTriggers.get(position.line);
        if (lastTriggerTime === undefined) return false;

        return (Date.now() - lastTriggerTime) < NESTriggerLogic.SAME_LINE_COOLDOWN;
    }

    /** 当用户编辑文档时调用 */
    onDocumentEdit(document: vscode.TextDocument): void {
        this.lastEditTimestamp = Date.now();
    }

    /** 当用户拒绝建议时调用 */
    onSuggestionRejected(): void {
        this.lastRejectionTimestamp = Date.now();
    }

    /** 当触发 NES 时调用，记录行号触发时间 */
    onNESTriggered(document: vscode.TextDocument, lineNumber: number): void {
        const docKey = document.uri.toString();
        if (!this.lineNumberTriggers.has(docKey)) {
            this.lineNumberTriggers.set(docKey, new Map());
        }
        this.lineNumberTriggers.get(docKey)!.set(lineNumber, Date.now());
    }
}
```

        // 4. 构建提示词
        const prompt = isNES
            ? this.promptBuilder.buildNextEditPrompt(ctx)
            : this.promptBuilder.buildInlineCompletionPrompt(ctx);

        // 5. 获取模型并发送请求
        const model = await selectModel();
        if (!model) return [];

        const response = await model.sendRequest(prompt, {}, token);

        // 6. 解析响应
        const suggestion = await this.responseParser.parse(response, document, position);

        // 7. 缓存并返回
        this.cache.set(document, position, suggestion);
        return suggestion;
    }
}
```

---

### Phase 4: 提示词构建

**行内补全提示词（精简版）：**
```typescript
function buildInlineCompletionPrompt(ctx: ContextInfo) {
    return [
        vscode.LanguageModelChatMessage.User(`
You are a code completion assistant. Complete the code at the cursor position.

Language: ${ctx.language}
File: ${ctx.fileName}

\`\`\`${ctx.language}
${ctx.prefix}<|cursor|>${ctx.suffix}
\`\`\`

Rules:
- Only output the completion text, no explanations
- Match the existing code style
- Keep completions concise (1-5 lines)
        `)
    ];
}
```

**NES 提示词（参考 Copilot）：**
```typescript
function buildNextEditPrompt(ctx: ContextInfo) {
    return [
        vscode.LanguageModelChatMessage.User(`
You are a next-edit prediction assistant. Predict the next code change.

Language: ${ctx.language}

=== Recently viewed code ===
${ctx.recentSnippets}

=== Current file ===
\`\`\`${ctx.language}
${ctx.fileContent}
\`\`\`

=== Edit history ===
${ctx.editHistory}

=== Code to edit ===
<|code_to_edit|>
${ctx.codeWindow}
</|code_to_edit|>

=== Cursor position ===
<|cursor|>

Task: Predict and complete the changes the developer would make next.

Output format:
- If changes needed: <EDIT>rewritten code</EDIT>
- If no changes: <NO_CHANGE>

Rules:
- Only modify the <|code_to_edit|> section
- Don't revert the developer's last change
- Match existing code style
        `)
    ];
}
```

---

### Phase 5: 上下文收集与裁剪

```typescript
// src/prompt/contextCollector.ts
export class ContextCollector {

    collect(document: vscode.TextDocument, position: vscode.Position): ContextInfo {
        const maxLines = getConfig<number>('context.maxLines', 50);
        const halfLines = Math.floor(maxLines / 2);

        // 光标前的代码
        const startLine = Math.max(0, position.line - halfLines);
        const prefix = document.getText(new Range(startLine, 0, position.line, position.character));

        // 光标后的代码
        const endLine = Math.min(document.lineCount - 1, position.line + halfLines);
        const suffix = document.getText(new Range(position.line, position.character, endLine, 0));

        // 编辑历史（来自 VS Code 的 document version）
        const editHistory = this.getEditHistory(document);

        return {
            language: document.languageId,
            fileName: document.fileName,
            prefix,
            suffix,
            editHistory,
            codeWindow: this.getCodeWindow(document, position),
            fileContent: document.getText(),
        };
    }
}
```

---

### Phase 6: 模型选择器命令

```typescript
// src/commands/selectModel.ts
export async function selectModelCommand() {
    // 列出所有可用的语言模型（包括用户 BYOK 注册的）
    const allModels = await vscode.lm.selectChatModels();

    if (allModels.length === 0) {
        vscode.window.showWarningMessage(
            'No language models available. Please configure a BYOK model in VS Code settings.'
        );
        return;
    }

    const items = allModels.map(m => ({
        label: m.name,
        description: `${m.vendor}/${m.family}`,
        detail: `ID: ${m.id}`,
        model: m,
    }));

    const picked = await vscode.window.showQuickPick(items, {
        placeHolder: 'Select a model for Inline Suggest',
    });

    if (picked) {
        const config = vscode.workspace.getConfiguration('inlineSuggest');
        await config.update('model.id', picked.model.id);
        await config.update('model.vendor', picked.model.vendor);
        await config.update('model.family', picked.model.family);
        vscode.window.showInformationMessage(
            `Inline Suggest: Using ${picked.label}`
        );
    }
}
```

---

### Phase 7: 缓存

```typescript
// src/cache/suggestionCache.ts
export class SuggestionCache {
    private cache = new Map<string, { result: InlineCompletionItem[]; timestamp: number }>();
    private readonly TTL = 30_000; // 30秒

    get(doc: TextDocument, pos: Position): InlineCompletionItem[] | undefined {
        const key = this.makeKey(doc, pos);
        const entry = this.cache.get(key);
        if (entry && Date.now() - entry.timestamp < this.TTL) {
            return entry.result;
        }
        this.cache.delete(key);
        return undefined;
    }

    set(doc: TextDocument, pos: Position, items: InlineCompletionItem[]): void {
        this.cache.set(this.makeKey(doc, pos), { result: items, timestamp: Date.now() });
    }
}
```

---

## 五、实现顺序

| 阶段        | 任务                                 | 依赖    | 预计工作量 |
| ----------- | ------------------------------------ | ------- | ---------- |
| **Phase 1** | 项目骨架、package.json               | 无      | 小         |
| **Phase 2** | 模型选择与调用                       | Phase 1 | 小         |
| **Phase 3** | InlineCompletionProvider（行内补全） | Phase 2 | 中         |
| **Phase 4** | 提示词模板                           | Phase 3 | 小         |
| **Phase 5** | 上下文收集                           | Phase 3 | 中         |
| **Phase 6** | 模型选择器命令                       | Phase 2 | 小         |
| **Phase 7** | 缓存                                 | Phase 3 | 小         |

**关键路径：** Phase 1 → Phase 2 → Phase 3

---

## 六、关键技术决策

| 决策点     | 选择                             | 理由                                  |
| ---------- | -------------------------------- | ------------------------------------- |
| 模型来源   | vscode.lm.selectChatModels       | 使用用户 BYOK 模型，无需自建 Provider |
| API 调用   | model.sendRequest（VS Code API） | 统一接口，自动处理流式响应            |
| 提示词长度 | 控制在 4000 tokens 以内          | 平衡准确率和响应速度                  |
| 缓存策略   | 基于文档版本+位置的 30s TTL      | 避免重复请求                          |
| NES 判断   | 多条件冷却机制                   | 参考 Copilot 的 InlineEditTriggerer   |

---

## 七、已知限制与后续迭代

### 已知限制
1. 依赖用户已配置的 BYOK 模型，无模型时功能不可用
2. NES 的光标跳转预测需要额外的小模型（初版可简化）
3. 不同模型的响应格式可能需要适配

### 后续迭代
- [ ] 快捷键配置
- [ ] 状态栏指示
- [ ] 更智能的 NES（光标跳转预测）
- [ ] 支持多模型切换（行内补全用快模型，NES 用强模型）
