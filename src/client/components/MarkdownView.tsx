/**
 * 统一 Markdown 渲染视口（预览面板与用户消息共用）：
 * 负责 `renderMarkdown`、`data-mono` 连字属性、`activateMarkdown` 扩展激活、
 * `handleMarkdownClick`（图片灯箱 / wikilink 复制）与 `<ImageLightbox>`。
 */

import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type MouseEvent, type MutableRefObject } from 'react';
import { ImageLightbox } from '@deepseek-ai/dsh-client-ui-primitives';
import { useT } from '../i18n';
import { usePref, type CodinputPrefs } from '../prefs';
import {
  activateMarkdown,
  handleMarkdownClick,
  renderMarkdown,
  type MarkdownImageTarget,
  type MarkdownSurface,
} from '../markdown';

const selectMarkdownMono = (p: CodinputPrefs): boolean => p.markdownMono;

export interface MarkdownViewProps {
  /** 待渲染的 Markdown 源码；未传 `html` 时按 `surface` 同步渲染。 */
  text?: string;
  /** 可选预渲染 HTML；传入时跳过重复 `renderMarkdown`。 */
  html?: string;
  surface: MarkdownSurface;
  className?: string;
  /** 外部读取 `.dci-md` 根 DOM 时传入的 ref（如 user-chips 装饰）。 */
  bodyRef?: MutableRefObject<HTMLDivElement | null>;
  /** 未被图片灯箱 / wikilink 复制命中的点击回调（如用户消息 chip 委托）。 */
  onClickUnhandled?: (event: MouseEvent<HTMLDivElement>) => void;
}

export function MarkdownView({
  text,
  html,
  surface,
  className,
  bodyRef,
  onClickUnhandled,
}: MarkdownViewProps): JSX.Element {
  const t = useT();
  const markdownMono = usePref(selectMarkdownMono);
  const renderedHtml = useMemo(
    () => (html !== undefined ? html : renderMarkdown(text ?? '', { surface })),
    [html, text, surface],
  );
  const internalRef = useRef<HTMLDivElement | null>(null);
  const setRefs = useCallback(
    (node: HTMLDivElement | null): void => {
      internalRef.current = node;
      if (bodyRef) bodyRef.current = node;
    },
    [bodyRef],
  );

  const [lightbox, setLightbox] = useState<MarkdownImageTarget | null>(null);
  const onClick = useCallback(
    (event: MouseEvent<HTMLDivElement>): void => {
      if (handleMarkdownClick(event, { onImage: setLightbox })) return;
      onClickUnhandled?.(event);
    },
    [onClickUnhandled],
  );

  useEffect(() => activateMarkdown(internalRef.current, surface), [renderedHtml, surface]);

  return (
    <>
      <div
        className={className ? `${className} dci-md` : 'dci-md'}
        data-dci-md={surface}
        data-mono={markdownMono ? 'true' : undefined}
        ref={setRefs}
        onClick={onClick}
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
      {lightbox ? (
        <ImageLightbox
          src={lightbox.src}
          alt={lightbox.alt}
          labels={{ dialog: t('image.preview'), close: t('image.closePreview') }}
          onClose={() => setLightbox(null)}
        />
      ) : null}
    </>
  );
}
