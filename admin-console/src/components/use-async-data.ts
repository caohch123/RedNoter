"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api/client";

/**
 * 页面里最常用的「请求一次 + 手动刷新」：
 * 返回数据、错误文案、加载状态和一个 reload。
 * 登录失效（401）时交给外壳处理：这里只把提示抛上去。
 */
export function useAsyncData<T>(load: () => Promise<T>, onUnauthorized?: () => void) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const reload = useCallback(() => {
    setLoading(true);
    load()
      .then((value) => {
        setData(value);
        setError("");
      })
      .catch((failure: unknown) => {
        if (failure instanceof ApiError && failure.status === 401) {
          onUnauthorized?.();
          return;
        }
        setError(failure instanceof ApiError ? failure.message : "加载失败，请稍后再试");
      })
      .finally(() => setLoading(false));
    // load 由调用方用 useCallback 固定，避免每次渲染都重新请求
  }, [load, onUnauthorized]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { data, error, loading, reload };
}
