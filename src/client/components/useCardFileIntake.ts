/**
 * 卡片级附件摄入（文档级粘贴路由注册 + 粘贴/拖放事件拦截）：
 * 惰性锁或忙碌态下拒绝摄入并在早退前清理 `dropActive`，避免落区提示卡死。
 */

import type * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { ComposerFileIntakeTarget, InputActions } from '../host-types';
import { addFilesToDraft, dragHasFiles } from '../attachments';

export function useCardFileIntake(options: {
  cardRef: { current: HTMLDivElement | null };
  sessionId: string | undefined;
  actions: InputActions | undefined;
  occurrence: 'main' | 'embedded' | undefined;
  officialAttachments: boolean;
  inert: boolean;
  machineBusy: boolean;
  notify: ((level: 'info' | 'error', text: string) => void) | undefined;
  bindFileIntake: ((target: ComposerFileIntakeTarget) => () => void) | undefined;
}): {
  dropActive: boolean;
  onPasteCapture: (event: React.ClipboardEvent<HTMLDivElement>) => void;
  onDragOverCapture: (event: React.DragEvent<HTMLDivElement>) => void;
  onDragLeave: (event: React.DragEvent<HTMLDivElement>) => void;
  onDropCapture: (event: React.DragEvent<HTMLDivElement>) => void;
} {
  const {
    cardRef,
    sessionId,
    actions,
    occurrence,
    officialAttachments,
    inert,
    machineBusy,
    notify,
    bindFileIntake,
  } = options;

  const [dropActive, setDropActive] = useState(false);

  const intakeRef = useRef<{ accepts: () => boolean; add: (files: readonly File[], directories?: ReadonlySet<File>) => void }>({
    accepts: () => false,
    add: () => {},
  });
  intakeRef.current = {
    accepts: () => !inert && !machineBusy && actions !== undefined && sessionId !== undefined,
    add: (files) => {
      addFilesToDraft(sessionId, actions, files, notify);
    },
  };
  useEffect(() => {
    if (bindFileIntake === undefined || cardRef.current === null || sessionId === undefined) return undefined;
    return bindFileIntake({
      card: cardRef.current,
      occurrence: occurrence ?? 'main',
      accepts: () => intakeRef.current.accepts(),
      add: (files, directories) => intakeRef.current.add(files, directories),
    });
  }, [bindFileIntake, cardRef, occurrence, sessionId]);

  const onPasteCapture = (event: React.ClipboardEvent<HTMLDivElement>): void => {
    if (inert || machineBusy) return;
    const files = event.clipboardData?.files;
    if (!files || files.length === 0) return;
    if (officialAttachments) {
      const path = event.nativeEvent.composedPath?.() ?? [];
      const inEditor = path.some((node) => node instanceof Element && node.classList.contains('cm-content'));
      const target = event.target instanceof Element ? event.target : null;
      if (!inEditor && target?.closest('.cm-content, .dci-cm-host') == null) return;
    }
    event.preventDefault();
    event.stopPropagation();
    addFilesToDraft(sessionId, actions, files, notify);
  };

  const onDragOverCapture = (event: React.DragEvent<HTMLDivElement>): void => {
    if (officialAttachments || inert || machineBusy) {
      if (dropActive) setDropActive(false);
      return;
    }
    if (!dragHasFiles(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    if (!dropActive) setDropActive(true);
  };

  const onDragLeave = (event: React.DragEvent<HTMLDivElement>): void => {
    if (officialAttachments) return;
    const related = event.relatedTarget instanceof Node ? event.relatedTarget : null;
    if (event.currentTarget.contains(related)) return;
    setDropActive(false);
  };

  const onDropCapture = (event: React.DragEvent<HTMLDivElement>): void => {
    setDropActive(false);
    if (officialAttachments) return;
    if (inert || machineBusy) return;
    const files = event.dataTransfer?.files;
    if (!files || files.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    addFilesToDraft(sessionId, actions, files, notify);
  };

  return { dropActive, onPasteCapture, onDragOverCapture, onDragLeave, onDropCapture };
}
