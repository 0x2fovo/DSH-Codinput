/** 统一 Markdown 渲染视口（预览面板与用户消息共用）。 */
import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type MouseEvent, type MutableRefObject } from 'react';
import { ImageLightbox } from '@deepseek-ai/dsh-client-ui-primitives';
import { useT } from '../i18n';
import { usePref, type CodinputPrefs } from '../prefs';
import { activateMarkdown, handleMarkdownClick, renderMarkdown, type MarkdownImageTarget, type MarkdownSurface } from '../markdown';

const selectPreviewMono = (p: CodinputPrefs): boolean => p.previewMono;
const selectUserMessageMono = (p: CodinputPrefs): boolean => p.userMessageMono;
const selectLigatures = (p: CodinputPrefs): boolean => p.ligatures;

export interface MarkdownViewProps {
  text?: string; html?: string; surface: MarkdownSurface; className?: string;
  bodyRef?: MutableRefObject<HTMLDivElement | null>;
  onClickUnhandled?: (event: MouseEvent<HTMLDivElement>) => void;
}

export function MarkdownView({ text, html, surface, className, bodyRef, onClickUnhandled }: MarkdownViewProps): JSX.Element {
  const t = useT();
  const mono = usePref(surface === 'user-message' ? selectUserMessageMono : selectPreviewMono);
  const ligatures = usePref(selectLigatures);
  const renderedHtml = useMemo(() => (html !== undefined ? html : renderMarkdown(text ?? '', { surface })), [html, text, surface]);
  const internalRef = useRef<HTMLDivElement | null>(null);
  const setRefs = useCallback((node: HTMLDivElement | null): void => {
    internalRef.current = node;
    if (bodyRef) bodyRef.current = node;
  }, [bodyRef]);
  const [lightbox, setLightbox] = useState<MarkdownImageTarget | null>(null);
  const onClick = useCallback((event: MouseEvent<HTMLDivElement>): void => {
    if (!handleMarkdownClick(event, { onImage: setLightbox })) onClickUnhandled?.(event);
  }, [onClickUnhandled]);
  useEffect(() => activateMarkdown(internalRef.current, surface), [renderedHtml, surface]);
  return (
    <>
      <div
        className={className ? `${className} dci-md` : 'dci-md'}
        data-dci-md={surface}
        data-mono={mono ? 'true' : undefined}
        data-lig={ligatures ? 'true' : undefined}
        ref={setRefs}
        onClick={onClick}
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
      {lightbox && (
        <ImageLightbox
          src={lightbox.src} alt={lightbox.alt}
          labels={{ dialog: t('image.preview'), close: t('image.closePreview') }}
          onClose={() => setLightbox(null)}
        />
      )}
    </>
  );
}
