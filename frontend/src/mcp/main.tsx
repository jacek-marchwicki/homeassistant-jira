import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  applyDocumentTheme,
  type McpUiHostContext,
} from '@modelcontextprotocol/ext-apps';
import {
  useApp,
  useHostStyleVariables,
} from '@modelcontextprotocol/ext-apps/react';
import '../tokens/theme.css';
import {
  TaskCardApp,
  type McpTaskPayload,
  type ToolCallResult,
} from './TaskCardApp.tsx';

function McpTaskCardBridge() {
  const [taskPayload, setTaskPayload] = useState<McpTaskPayload | null>(null);
  const [hostError, setHostError] = useState<string | null>(null);
  const [hostContext, setHostContext] = useState<McpUiHostContext | undefined>(undefined);

  const applyThemeFromContext = useCallback((ctx?: McpUiHostContext) => {
    if (!ctx) return;
    setHostContext(ctx);
    if (ctx.theme === 'light' || ctx.theme === 'dark') {
      applyDocumentTheme(ctx.theme);
    }
  }, []);

  const { app, error } = useApp({
    appInfo: {
      name: 'Home Tasks Manager Task Card',
      version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.14.3',
    },
    capabilities: {},
    onAppCreated: (createdApp) => {
      createdApp.ontoolresult = (result) => {
        setHostError(null);
        const structured = result.structuredContent as Record<string, unknown> | undefined;
        if (structured && typeof structured.key === 'string') {
          setTaskPayload(structured as unknown as McpTaskPayload);
          return;
        }
        const textBlock = result.content?.find(
          (item): item is { type: 'text'; text: string } =>
            item.type === 'text' && typeof (item as { text?: unknown }).text === 'string'
        );
        if (textBlock) {
          try {
            const parsed = JSON.parse(textBlock.text) as Record<string, unknown>;
            if (typeof parsed.key === 'string') {
              setTaskPayload(parsed as unknown as McpTaskPayload);
            }
          } catch {
            // Keep waiting / show error if unparseable
          }
        }
      };

      createdApp.onerror = (err) => {
        setHostError(err.message);
      };

      createdApp.onhostcontextchanged = (ctx) => {
        applyThemeFromContext(ctx);
      };
    },
  });

  useEffect(() => {
    if (!app) return;
    const initialCtx = app.getHostContext();
    applyThemeFromContext(initialCtx);
  }, [app, applyThemeFromContext]);

  useHostStyleVariables(app, hostContext);

  const handleCallTool = useCallback(
    async (name: string, args: Record<string, unknown>): Promise<ToolCallResult> => {
      if (!app) {
        return {
          isError: true,
          content: [{ type: 'text', text: 'MCP host bridge is not connected yet' }],
        };
      }
      const res = await app.callServerTool({ name, arguments: args });
      return res as unknown as ToolCallResult;
    },
    [app]
  );

  const handleUpdateModelContext = useCallback(
    async (summaryText: string): Promise<void> => {
      if (!app) return;
      try {
        await app.updateModelContext({
          content: [{ type: 'text', text: summaryText }],
        });
      } catch {
        // Host may not support updateModelContext; safe to ignore
      }
    },
    [app]
  );

  const handleOpenLink = useCallback(
    async (url: string): Promise<void> => {
      if (!app) {
        window.open(url, '_blank', 'noopener,noreferrer');
        return;
      }
      try {
        await app.openLink({ url });
      } catch {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    },
    [app]
  );

  return (
    <div className="p-2 bg-transparent">
      <TaskCardApp
        taskPayload={taskPayload}
        onCallTool={handleCallTool}
        onUpdateModelContext={handleUpdateModelContext}
        onOpenLink={handleOpenLink}
        initialError={error?.message || hostError}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <McpTaskCardBridge />
  </StrictMode>
);
