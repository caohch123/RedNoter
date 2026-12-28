"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, FileText, Folder, FolderOpen, Loader2, RefreshCw, Trash2, Upload, X } from "lucide-react";
import { pi, type PiFile, type PiFilesResult, type PiUploadSkipped, type PiWorkspaceRef } from "@/lib/api/pi";
import type { useComposerDraft } from "./composer-draft";
import { Markdown } from "./Markdown";
import {
  buildFileTree,
  collectFromDataTransfer,
  collectFromFileList,
  formatBytes,
  MAX_WORKSPACE_BYTES,
  prepareUpload,
  UploadCancelledError,
  uploadInBatches,
  type CollectedUpload,
  type PreparedUpload,
  type TreeNode,
} from "./workspace-upload";
import styles from "./pi.module.css";
import shell from "../workspace.module.css";

function normalizeFilesResult(result: PiFilesResult | null | undefined): PiFilesResult {
  const files = Array.isArray(result?.files) ? result.files : [];
  return {
    files,
    directories: Array.isArray(result?.directories) ? result.directories : [],
    totalBytes: typeof result?.totalBytes === "number"
      ? result.totalBytes
      : files.reduce((sum, item) => sum + (item.size ?? 0), 0),
    maxBytes: typeof result?.maxBytes === "number" ? result.maxBytes : MAX_WORKSPACE_BYTES,
  };
}

export function useSessionFiles(
  draftId: string,
  { validateRefs, setWorkspaceRefs }: ReturnType<typeof useComposerDraft>,
  setNotice: (message: string) => void,
) {
  const [drawer, setDrawer] = useState<"files" | null>(null);
  const [filesInfo, setFilesInfo] = useState<PiFilesResult>({ files: [], directories: [], totalBytes: 0, maxBytes: MAX_WORKSPACE_BYTES });
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => new Set(["references"]));
  const [pendingConflict, setPendingConflict] = useState<PreparedUpload | null>(null);
  const [uploading, setUploading] = useState<{ completedFiles: number; totalFiles: number; currentPath: string } | null>(null);
  const [uploadReport, setUploadReport] = useState<{
    savedCount: number;
    remappedNames: string[];
    skipped: PiUploadSkipped[];
    cancelled?: boolean;
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ path: string; kind: "file" | "dir"; name: string } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileUpload = useRef<HTMLInputElement>(null);
  const uploadAbort = useRef<AbortController | null>(null);
  const collectingUpload = useRef(false);
  const [filePreview, setFilePreview] = useState<{
    file: PiFile;
    loading: boolean;
    error: string | null;
    text: string | null;
    mode: "image" | "video" | "markdown" | "text" | "binary";
  } | null>(null);

  const openFilePreview = useCallback(async (file: PiFile) => {
    const lower = file.name.toLowerCase();
    const isImage = file.mime.startsWith("image/") || /\.(png|jpe?g|webp|gif|svg)$/i.test(lower);
    const isMarkdown = file.mime === "text/markdown" || /\.(md|markdown)$/i.test(lower);
    const isText = isMarkdown || file.mime.startsWith("text/") || file.mime === "application/json" || /\.(txt|json|csv|ya?ml|xml|log)$/i.test(lower);
    if (isImage || file.mime.startsWith("video/")) {
      setFilePreview({ file, loading: false, error: null, text: null, mode: isImage ? "image" : "video" });
      return;
    }
    if (!isText) {
      setFilePreview({ file, loading: false, error: null, text: null, mode: "binary" });
      return;
    }
    const mode = isMarkdown ? "markdown" : "text";
    setFilePreview({ file, loading: true, error: null, text: null, mode });
    try {
      const response = await fetch(pi.fileUrl(draftId, file.path), { credentials: "same-origin" });
      if (!response.ok) throw new Error("无法加载文件内容");
      const bytes = await response.arrayBuffer();
      const decoded = new TextDecoder("utf-8").decode(bytes);
      setFilePreview((prev) => (prev?.file.path === file.path ? { ...prev, loading: false, text: decoded } : prev));
    } catch (cause) {
      setFilePreview((prev) => (prev?.file.path === file.path
        ? { ...prev, loading: false, error: cause instanceof Error ? cause.message : "预览失败" }
        : prev));
    }
  }, [draftId]);

  const loadFiles = useCallback(async () => {
    const normalized = normalizeFilesResult(await pi.files(draftId));
    setFilesInfo(normalized);
    return normalized;
  }, [draftId]);

  useEffect(() => {
    let cancelled = false;
    void pi.files(draftId).then((result) => {
      if (!cancelled) {
        const files = normalizeFilesResult(result);
        setFilesInfo(files);
        validateRefs(files);
      }
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [draftId, validateRefs]);

  useEffect(() => () => {
    uploadAbort.current?.abort();
  }, [draftId]);

  const fileTree = useMemo(
    () => buildFileTree(filesInfo.files, filesInfo.directories),
    [filesInfo.files, filesInfo.directories],
  );

  const toggleDir = (path: string) => {
    setExpandedDirs((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const toggleWorkspaceRef = (ref: PiWorkspaceRef) => {
    setFileError(null);
    setWorkspaceRefs((items) => {
      if (items.some((item) => item.path === ref.path)) {
        return items.filter((item) => item.path !== ref.path);
      }
      if (items.length >= 10) {
        setFileError("每轮对话最多引用 10 个资料文件或文件夹");
        return items;
      }
      return [...items, ref];
    });
  };

  const executeUpload = async (prepared: PreparedUpload, conflict: "overwrite" | "rename") => {
    setPendingConflict(null);
    setUploadReport(null);
    setFileError(null);
    const controller = new AbortController();
    uploadAbort.current = controller;
    setUploading({ completedFiles: 0, totalFiles: prepared.accepted.length, currentPath: "" });
    try {
      const result = await uploadInBatches({
        draftId,
        accepted: prepared.accepted,
        emptyDirs: prepared.emptyDirs,
        conflict,
        signal: controller.signal,
        onProgress: setUploading,
      });
      const remappedNames = Object.entries(result.rootMap)
        .filter(([from, to]) => from !== to)
        .map(([from, to]) => `${from} → ${to}`);
      if (prepared.reservedRemapped && !remappedNames.some((item) => item.startsWith("references →"))) {
        remappedNames.unshift("references → references-导入");
      }
      const addedDirs = new Set<string>();
      for (const item of result.saved) {
        if (item.path.includes("/")) addedDirs.add(item.path.split("/")[0]);
      }
      for (const mapped of Object.values(result.rootMap)) {
        if (mapped) addedDirs.add(mapped);
      }
      for (const dir of prepared.emptyDirs) {
        const top = dir.split("/")[0];
        if (top) addedDirs.add(result.rootMap[top] ?? top);
      }
      const addedRefs: PiWorkspaceRef[] = [
        ...Array.from(addedDirs, (dir) => ({ path: dir, kind: "dir" as const, name: dir })),
        ...result.saved
          .filter((item) => !item.path.includes("/"))
          .map((item) => ({ path: item.path, kind: "file" as const, name: item.name })),
      ];
      setExpandedDirs((current) => {
        const next = new Set(current);
        for (const dir of addedDirs) next.add(dir);
        return next;
      });
      if (addedRefs.length > 0) {
        setWorkspaceRefs((current) => {
          const next = [...current];
          for (const ref of addedRefs) {
            if (next.length >= 10) break;
            if (!next.some((existing) => existing.path === ref.path)) next.push(ref);
          }
          return next;
        });
      }
      await loadFiles().catch(() => undefined);
      const skipped = [...prepared.skipped, ...result.skipped];
      setUploadReport({
        savedCount: result.saved.length,
        remappedNames,
        skipped,
      });
      if (drawer !== "files" && skipped.length > 0) {
        setNotice(`已跳过 ${skipped.length} 项，点底栏「已导入」可查看详情`);
      }
    } catch (error) {
      await loadFiles().catch(() => undefined);
      if (error instanceof UploadCancelledError) {
        setUploadReport({ savedCount: 0, remappedNames: [], skipped: [], cancelled: true });
      } else {
        const msg = error instanceof Error ? error.message : "上传参考资料失败";
        setFileError(msg);
        if (drawer !== "files") setNotice(msg);
      }
    } finally {
      uploadAbort.current = null;
      setUploading(null);
    }
  };

  const handleCollected = async (collectPromise: Promise<CollectedUpload> | CollectedUpload) => {
    if (collectingUpload.current || uploadAbort.current || pendingConflict) return;
    collectingUpload.current = true;
    setFileError(null);
    setUploadReport(null);
    setPendingConflict(null);
    setPendingDelete(null);
    try {
      const collected = await collectPromise;
      if (!collected.files.length && !collected.emptyDirs.length && !collected.preSkipped.length) return;
      const latest = await loadFiles().catch(() => filesInfo);
      const prepared = prepareUpload(collected, latest.files, latest.directories, latest.totalBytes);
      if (!prepared.accepted.length && !prepared.emptyDirs.length) {
        setUploadReport({ savedCount: 0, remappedNames: [], skipped: prepared.skipped });
        if (prepared.skipped.length > 0) setDrawer("files");
        return;
      }
      if (prepared.conflicts.length > 0) {
        setPendingConflict(prepared);
        setDrawer("files");
        return;
      }
      await executeUpload(prepared, "overwrite");
    } catch {
      setNotice("无法读取选定的参考文件");
    } finally {
      collectingUpload.current = false;
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setFileError(null);
    try {
      const { deleted } = await pi.deleteFile(draftId, pendingDelete.path);
      setWorkspaceRefs((items) => items.filter((item) => item.path !== deleted && !item.path.startsWith(`${deleted}/`)));
      setPendingDelete(null);
      await loadFiles();
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "删除失败");
    }
  };

  return {
    drawer, setDrawer, filesInfo, fileUpload, loadFiles, handleCollected, uploadAbort, collectingUpload,
    pendingConflict, setPendingConflict, uploading, uploadReport, setUploadReport, executeUpload,
    pendingDelete, setPendingDelete, confirmDelete, fileError, setFileError,
    fileTree, expandedDirs, toggleDir, toggleWorkspaceRef, openFilePreview, filePreview, setFilePreview,
  };
}

export type SessionFiles = ReturnType<typeof useSessionFiles>;

export function FilePicker({ files }: { files: SessionFiles }) {
  const { fileUpload, handleCollected } = files;
  return (
    <input
      ref={fileUpload}
      type="file"
      multiple
      hidden
      data-entry="pi-file-upload"
      onChange={(event) => {
        const list = event.target.files;
        const collected = list ? collectFromFileList(list) : null;
        event.target.value = "";
        if (collected) void handleCollected(collected);
      }}
    />
  );
}

export function ReferenceDrawer({ files, busy, workspaceRefs }: {
  files: SessionFiles;
  busy: boolean;
  workspaceRefs: PiWorkspaceRef[];
}) {
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const {
    drawer, setDrawer, filesInfo, fileUpload, loadFiles, handleCollected,
    setPendingConflict, uploading, setPendingDelete, fileError, setFileError,
    fileTree, expandedDirs, toggleDir, toggleWorkspaceRef, openFilePreview,
  } = files;
  return (
    <Drawer title="参考资料" open={drawer === "files"} close={() => { setPendingDelete(null); setPendingConflict(null); setDrawer(null); }}>
      <div
        className={`${styles.dropZone} ${dragging ? styles.dropActive : ""}`}
        onDragEnter={(event) => {
          event.preventDefault();
          if (busy || uploading) return;
          dragDepth.current += 1;
          setDragging(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = busy || uploading ? "none" : "copy";
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          if (busy || uploading || !event.dataTransfer) return;
          // 必须在任何 await 之前读取 DataTransfer 条目，否则浏览器会清空列表。
          const collectedPromise = collectFromDataTransfer(event.dataTransfer);
          void handleCollected(collectedPromise);
        }}
      >
        <div className={styles.drawerActions}>
          <button type="button" disabled={busy || Boolean(uploading)} onClick={() => fileUpload.current?.click()}><Upload size={14} />上传文件</button>
          <button type="button" disabled={Boolean(uploading)} onClick={() => void loadFiles()}><RefreshCw size={13} />刷新</button>
          <span className={styles.quota}>{formatBytes(filesInfo.totalBytes)} / {formatBytes(filesInfo.maxBytes)}</span>
        </div>

        {dragging && <div className={styles.dropBanner}><Upload size={15} />松开鼠标即可导入文件</div>}
        {busy && <p className={styles.busyBanner}>助手正在回复中，暂时不能上传或删除参考资料。</p>}
        {fileError && <div className={styles.wsCard} data-kind="danger" role="alert">
          <div className={styles.wsCardHead}><strong>操作提示</strong><button type="button" aria-label="关闭错误提示" onClick={() => setFileError(null)}><X size={13} /></button></div>
          <span>{fileError}</span>
        </div>}

        <FileOperationCards files={files} />

        {fileTree.length === 0
          ? <p className={styles.muted}>还没有上传参考资料。点击「选择文件夹」「上传文件」，或将文件夹直接拖到这里。</p>
          : <WorkspaceTree
            nodes={fileTree}
            expanded={expandedDirs}
            onToggle={toggleDir}
            workspaceRefs={workspaceRefs}
            onToggleRef={toggleWorkspaceRef}
            onPreviewFile={(file) => void openFilePreview(file)}
            onAskDelete={setPendingDelete}
            busy={busy || Boolean(uploading)}
          />}
      </div>
    </Drawer>
  );
}

function FileOperationCards({ files }: { files: SessionFiles }) {
  const {
    uploading, uploadAbort, pendingConflict, executeUpload, setPendingConflict,
    pendingDelete, setPendingDelete, confirmDelete, uploadReport, setUploadReport,
  } = files;
  return <>
    {uploading && <div className={styles.wsCard} role="status">
      <div className={styles.wsCardHead}>
        <strong>正在上传参考资料（{uploading.completedFiles} / {uploading.totalFiles}）</strong>
        <button type="button" onClick={() => uploadAbort.current?.abort()}>取消</button>
      </div>
      <div className={styles.progressTrack}>
        <div className={styles.progressBar} style={{ width: `${uploading.totalFiles ? Math.round((uploading.completedFiles / uploading.totalFiles) * 100) : 100}%` }} />
      </div>
      {uploading.currentPath && <small className={styles.muted}>{uploading.currentPath}</small>}
    </div>}

    {pendingConflict && <div className={styles.wsCard} data-kind="warn" role="alertdialog" aria-label="处理同名冲突">
      <strong>资料库中已存在同名文件或文件夹</strong>
      <span>检测到冲突：{pendingConflict.conflicts.slice(0, 5).join("、")}{pendingConflict.conflicts.length > 5 ? ` 等 ${pendingConflict.conflicts.length} 项` : ""}</span>
      <div className={styles.wsCardActions}>
        <button type="button" className={shell.primary} onClick={() => void executeUpload(pendingConflict, "overwrite")}>覆盖合并</button>
        <button type="button" className={shell.tonal} onClick={() => void executeUpload(pendingConflict, "rename")}>另存为新目录</button>
        <button type="button" className={shell.quiet} onClick={() => setPendingConflict(null)}>取消</button>
      </div>
    </div>}

    {pendingDelete && <div className={styles.wsCard} data-kind="danger" role="alertdialog" aria-label="确认删除">
      <strong>确认删除{pendingDelete.kind === "dir" ? "文件夹" : "文件"}「{pendingDelete.path}」？</strong>
      <span>{pendingDelete.kind === "dir" ? "目录内所有文件都会从当前笔记的参考资料中移除。" : "删除后将无法恢复。"}</span>
      <div className={styles.wsCardActions}>
        <button type="button" className={shell.primary} onClick={() => void confirmDelete()}>确认删除</button>
        <button type="button" className={shell.quiet} onClick={() => setPendingDelete(null)}>取消</button>
      </div>
    </div>}

    {uploadReport && <div className={styles.wsCard} role="status">
      <div className={styles.wsCardHead}>
        <strong>{uploadReport.cancelled ? "已取消后续上传" : `已保存 ${uploadReport.savedCount} 个参考文件`}</strong>
        <button type="button" aria-label="关闭上传报告" onClick={() => setUploadReport(null)}><X size={13} /></button>
      </div>
      {uploadReport.remappedNames.length > 0 && <small className={styles.muted}>目录已映射：{uploadReport.remappedNames.join("；")}</small>}
      {uploadReport.skipped.length > 0 && <details>
        <summary>已跳过 {uploadReport.skipped.length} 项（系统目录 / 不支持格式 / 超限）</summary>
        <ul className={styles.skipList}>
          {uploadReport.skipped.slice(0, 50).map((item, index) => <li key={`${item.path}-${index}`}>{item.path} — {item.detail}</li>)}
          {uploadReport.skipped.length > 50 && <li>……其余 {uploadReport.skipped.length - 50} 项已省略</li>}
        </ul>
      </details>}
    </div>}
  </>;
}

export function FilePreview({ files, draftId }: { files: SessionFiles; draftId: string }) {
  const { filePreview, setFilePreview } = files;
  return <>
    {filePreview && <div className={styles.lightboxBackdrop} role="dialog" aria-modal="true" aria-label={`预览 ${filePreview.file.name}`}
      onClick={() => setFilePreview(null)}>
      <div className={`${styles.lightboxPanel} ${styles.filePreviewPanel}`} onClick={(event) => event.stopPropagation()}>
        <header className={styles.lightboxHead}>
          <strong title={filePreview.file.path}>{filePreview.file.name}</strong>
          <button type="button" aria-label="关闭文件预览" onClick={() => setFilePreview(null)}><X size={18} /></button>
        </header>
        <div className={styles.filePreviewBody}>
          {filePreview.loading ? (
            <p className={styles.muted}><Loader2 size={14} className={styles.spin} /> 正在读取文件内容…</p>
          ) : filePreview.error ? (
            <p className={styles.muted}>{filePreview.error}</p>
          ) : filePreview.mode === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={pi.fileUrl(draftId, filePreview.file.path)} alt={filePreview.file.name} className={styles.filePreviewImg} />
          ) : filePreview.mode === "video" ? (
            <video src={pi.fileUrl(draftId, filePreview.file.path)} aria-label={filePreview.file.name} controls playsInline preload="metadata" className={styles.filePreviewImg} />
          ) : filePreview.mode === "markdown" ? (
            <div className={styles.filePreviewMarkdown}>
              <Markdown text={filePreview.text ?? ""} />
            </div>
          ) : filePreview.mode === "text" ? (
            <pre className={styles.filePreviewPre}>{filePreview.text ?? ""}</pre>
          ) : (
            <div className={styles.filePreviewFallback}>
              <p className={styles.muted}>当前文件格式（{filePreview.file.mime}）暂不支持直接预览。</p>
              <a className={shell.tonal} href={pi.fileUrl(draftId, filePreview.file.path)} target="_blank" rel="noreferrer">在新标签页打开</a>
            </div>
          )}
        </div>
      </div>
    </div>}
  </>;
}

function Drawer({ title, open, close, children, className }: { title: string; open: boolean; close: () => void; children: ReactNode; className?: string }) {
  if (!open) return null;
  return <div className={styles.drawer} role="dialog" aria-label={title}>
    <header><strong>{title}</strong><button type="button" aria-label="关闭" onClick={close}><X size={16} /></button></header>
    <div className={`${styles.drawerBody} ${className ?? ""}`}>{children}</div>
  </div>;
}

function WorkspaceTree({
  nodes, expanded, onToggle, workspaceRefs, onToggleRef, onPreviewFile, onAskDelete, busy,
}: {
  nodes: TreeNode[];
  expanded: Set<string>;
  onToggle: (path: string) => void;
  workspaceRefs: PiWorkspaceRef[];
  onToggleRef: (ref: PiWorkspaceRef) => void;
  onPreviewFile: (file: PiFile) => void;
  onAskDelete: (target: { path: string; kind: "file" | "dir"; name: string }) => void;
  busy: boolean;
}) {
  return <ul className={styles.treeBox}>
    {nodes.map((node) => {
      const isRef = workspaceRefs.some((item) => item.path === node.path);
      if (node.kind === "dir") {
        const isOpen = expanded.has(node.path);
        return <li key={node.path} className={styles.treeNode}>
          <div className={styles.treeRow} data-dir="true">
            <button type="button" className={styles.treeToggle} aria-expanded={isOpen} onClick={() => onToggle(node.path)} title={node.path}>
              {isOpen ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
              {isOpen ? <FolderOpen size={14} aria-hidden="true" /> : <Folder size={14} aria-hidden="true" />}
              <span>{node.name}</span>
            </button>
            {node.readonly && <span className={styles.readonlyTag}>系统资料</span>}
            <span className={styles.treeMeta}>{node.fileCount} 项 · {formatBytes(node.totalSize)}</span>
            <div className={styles.rowActions}>
              <button type="button" data-active={isRef} onClick={() => onToggleRef({ path: node.path, kind: "dir", name: node.name })}>
                {isRef ? "已引用" : "引用"}
              </button>
              {!node.readonly && <button type="button" data-danger="true" disabled={busy} aria-label={`删除文件夹 ${node.name}`} title="删除文件夹"
                onClick={() => onAskDelete({ path: node.path, kind: "dir", name: node.name })}>
                <Trash2 size={13} />
              </button>}
            </div>
          </div>
          {isOpen && node.children.length > 0 && <div className={styles.treeChildren}>
            <WorkspaceTree
              nodes={node.children}
              expanded={expanded}
              onToggle={onToggle}
              workspaceRefs={workspaceRefs}
              onToggleRef={onToggleRef}
              onPreviewFile={onPreviewFile}
              onAskDelete={onAskDelete}
              busy={busy}
            />
          </div>}
        </li>;
      }
      const isReadonlyRef = node.path.startsWith("references/");
      return <li key={node.path} className={styles.treeNode}>
        <div className={styles.treeRow} data-dir="false">
          <div className={styles.treeIdentity}>
            <FileText size={14} aria-hidden="true" />
            <strong title={node.path}>{node.name}</strong>
            <span className={styles.treeMeta}>{formatBytes(node.file.size)}{node.file.reference ? ` · v${node.file.reference.version}` : ""}</span>
          </div>
          <div className={styles.rowActions}>
            <button type="button" onClick={() => onPreviewFile(node.file)}>预览</button>
            <button type="button" data-active={isRef} onClick={() => onToggleRef({ path: node.path, kind: "file", name: node.name })}>
              {isRef ? "已引用" : "引用"}
            </button>
            {!isReadonlyRef && <button type="button" data-danger="true" disabled={busy} aria-label={`删除文件 ${node.name}`} title="删除文件"
              onClick={() => onAskDelete({ path: node.path, kind: "file", name: node.name })}>
              <Trash2 size={13} />
            </button>}
          </div>
        </div>
      </li>;
    })}
  </ul>;
}
