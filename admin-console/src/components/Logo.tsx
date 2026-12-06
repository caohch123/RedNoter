/** 四角星图标：摘星的品牌符号，和 web/src/components/ui/Logo.tsx 同一个形状 */
export function StarMark({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg aria-hidden="true" className={className} fill="currentColor" height={size} viewBox="0 0 24 24" width={size}>
      <path d="M12 2C12.8 8 16 11.2 22 12C16 12.8 12.8 16 12 22C11.2 16 8 12.8 2 12C8 11.2 11.2 8 12 2Z" />
    </svg>
  );
}
