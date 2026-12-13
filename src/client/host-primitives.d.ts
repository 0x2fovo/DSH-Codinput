/** 平台基线模块 `@deepseek-ai/dsh-client-ui-primitives` 的最小类型声明。 */
declare module '@deepseek-ai/dsh-client-ui-primitives' {
  import type { ReactElement } from 'react';

  export type TooltipSide = 'right' | 'left' | 'bottom' | 'top';
  export interface TooltipProps {
    label: string | (() => string);
    shortcutKeys?: readonly string[] | undefined;
    side?: TooltipSide;
    align?: 'center' | 'end';
    delayMs?: number;
    focusDelayMs?: number;
    gap?: number;
    disabled?: boolean;
    portal?: boolean;
    maxWidth?: number;
    openOnClick?: boolean;
    onlyWhenClipped?: boolean;
    children: ReactElement;
  }
  export interface ImageLightboxLabels { dialog: string; close: string }
  export interface IconProps { size?: number; className?: string }

  export function Tooltip(props: TooltipProps): ReactElement;
  export function ImageLightbox(props: {
    src: string; alt: string; labels: ImageLightboxLabels; onClose: () => void; contextMenuProps?: Record<string, unknown>;
  }): ReactElement;
  export function IconPlusOutlineMedium(props: IconProps): ReactElement;
  export function IconTriangleRightFillRegular(props: IconProps): ReactElement;
  export function IconChevronDownOutlineRegular(props: IconProps): ReactElement;
}
