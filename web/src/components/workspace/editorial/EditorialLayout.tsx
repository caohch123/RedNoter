"use client";

import type { HTMLAttributes, ReactNode, Ref } from "react";
import styles from "./editorial.module.css";

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

export interface EditorialPageHeaderProps {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  eyebrow?: string;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function EditorialPageHeader({
  title,
  subtitle,
  icon,
  eyebrow,
  meta,
  actions,
  className,
}: EditorialPageHeaderProps) {
  return (
    <header className={cx(styles.editorialScope, styles.pageHeader, className)}>
      <div className={styles.pageHeaderMain}>
        {eyebrow && <span className={styles.pageEyebrow}>{eyebrow}</span>}
        <div className={styles.pageTitleRow}>
          {icon && <span className={styles.pageTitleIcon}>{icon}</span>}
          <h1 className={styles.pageTitle}>{title}</h1>
          {meta && <div className={styles.pageMeta}>{meta}</div>}
        </div>
        {subtitle && <p className={styles.pageSubtitle}>{subtitle}</p>}
      </div>
      {actions && <div className={styles.pageActions}>{actions}</div>}
    </header>
  );
}

export interface EditorialToolbarProps {
  left?: ReactNode;
  right?: ReactNode;
  sticky?: boolean;
  className?: string;
  ariaLabel?: string;
}

export function EditorialToolbar({
  left,
  right,
  sticky = false,
  className,
  ariaLabel,
}: EditorialToolbarProps) {
  return (
    <div
      className={cx(styles.editorialScope, styles.toolbar, sticky && styles.toolbarSticky, className)}
      role={ariaLabel ? "region" : undefined}
      aria-label={ariaLabel}
    >
      {left && <div className={styles.toolbarSide}>{left}</div>}
      {right && <div className={styles.toolbarSide}>{right}</div>}
    </div>
  );
}

export interface EditorialCardProps extends HTMLAttributes<HTMLElement> {
  ref?: Ref<HTMLElement>;
  as?: "article" | "div" | "section";
  media?: ReactNode;
  footer?: ReactNode;
  interactive?: boolean;
  selected?: boolean;
  padding?: "none" | "sm" | "md";
}

export function EditorialCard({
  ref,
  as = "article",
  media,
  footer,
  interactive = false,
  selected = false,
  padding = "md",
  className,
  children,
  ...rest
}: EditorialCardProps) {
  const paddingClass =
    padding === "none"
      ? styles.cardPaddingNone
      : padding === "sm"
        ? styles.cardPaddingSm
        : styles.cardPaddingMd;

  const classes = cx(
    styles.editorialScope,
    styles.card,
    interactive && styles.cardInteractive,
    selected && styles.cardSelected,
    className,
  );

  const content = (
    <>
      {media && <div className={styles.cardMedia}>{media}</div>}
      <div className={cx(styles.cardBody, paddingClass)}>{children}</div>
      {footer && <div className={styles.cardFooter}>{footer}</div>}
    </>
  );

  if (as === "div") {
    return (
      <div ref={ref as Ref<HTMLDivElement>} className={classes} {...rest}>
        {content}
      </div>
    );
  }
  if (as === "section") {
    return (
      <section ref={ref as Ref<HTMLElement>} className={classes} {...rest}>
        {content}
      </section>
    );
  }
  return (
    <article ref={ref as Ref<HTMLElement>} className={classes} {...rest}>
      {content}
    </article>
  );
}

export interface EditorialEmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function EditorialEmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  className,
}: EditorialEmptyStateProps) {
  return (
    <div className={cx(styles.editorialScope, styles.emptyState, compact && styles.emptyStateCompact, className)}>
      {icon && <div className={styles.emptyIcon}>{icon}</div>}
      <h2 className={styles.emptyTitle}>{title}</h2>
      {description && <p className={styles.emptyDesc}>{description}</p>}
      {action && <div className={styles.emptyAction}>{action}</div>}
    </div>
  );
}
