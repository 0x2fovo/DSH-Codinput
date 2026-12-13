/** 语音输入座镜像：`conversation.input.activity`（崩溃/卸载时自动复位工具栏活跃态）。 */
import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { entryId, firstComponentEntry, renderSlotEntry, resolveSlotInject, translatorFor, useSlotEntries } from './slotEntry';

export interface VoiceActivityProps {
  sessionId: string | undefined;
  standard?: Record<string, unknown> | undefined;
  inputActions: unknown;
  locked: boolean;
  onActiveChange(active: boolean): void;
}

export const VoiceActivity = memo(function VoiceActivity(props: VoiceActivityProps): JSX.Element | null {
  const { sessionId, standard, inputActions, locked, onActiveChange } = props;
  const entries = useSlotEntries('conversation.input.activity');
  const entry = useMemo(() => firstComponentEntry(entries), [entries]);
  const resolvedInject = entry && sessionId ? resolveSlotInject(entry, sessionId) : undefined;
  const injected = resolvedInject && !resolvedInject.failed ? resolvedInject.props : null;
  const translator = useMemo(() => (entry ? translatorFor(entry, 'voice-input') : null), [entry]);
  const ready = Boolean(entry && sessionId && injected && translator);

  const onActiveChangeRef = useRef(onActiveChange);
  onActiveChangeRef.current = onActiveChange;

  useEffect(() => {
    if (!ready) onActiveChangeRef.current(false);
    return () => onActiveChangeRef.current(false);
  }, [ready]);

  const handleBoundaryError = useCallback(() => onActiveChangeRef.current(false), []);
  if (!entry || !sessionId || !injected || !translator) return null;

  const effectiveStandard = standard && 'inputActions' in standard ? standard : { ...(standard ?? {}), inputActions };
  return renderSlotEntry(entry, `activity:${entryId(entry, 0)}`, {
    sessionId, standard: effectiveStandard, ownerProps: { locked, onActiveChange },
    resolvedInject, translator, onError: handleBoundaryError,
  });
});
