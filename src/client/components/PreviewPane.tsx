/**
 * 实时 Markdown 预览面板：复用共享 `<MarkdownView>` 渲染安全 HTML、扩展激活与大图灯箱。
 */

import { t } from '../i18n';
import { MarkdownView } from './MarkdownView';

export function PreviewPane(props: {
  html: string;
  solo: boolean;
  previewRef: { current: HTMLDivElement | null };
}): JSX.Element {
  const { html, solo, previewRef } = props;
  return (
    <div className="dci-preview" data-solo={solo} ref={previewRef}>
      {html ? (
        <MarkdownView html={html} surface="preview" />
      ) : (
        <span style={{ opacity: 0.4 }}>{t('preview.empty')}</span>
      )}
    </div>
  );
}
