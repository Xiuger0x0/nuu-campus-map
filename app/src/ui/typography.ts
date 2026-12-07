/**
 * HeroUI 的文字樣式類別。標題要保留語意層級（h2、h3）但字級比 HeroUI Heading 小時，
 * 直接把這些類別加在原本的元素上（HeroUI 的 Heading 依層級決定字級，h2 會是 3xl）。
 */
export type TypeScale = 'h3' | 'h4' | 'h5' | 'h6' | 'body' | 'body-sm' | 'body-xs';
export const ty = (type: TypeScale, opts: { muted?: boolean; weight?: 'medium' | 'semibold' | 'bold' } = {}) =>
  `typography typography--${type}${opts.muted ? ' typography--color-muted' : ''}${opts.weight ? ` typography--weight-${opts.weight}` : ''}`;
