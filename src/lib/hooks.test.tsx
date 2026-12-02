// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useRequest } from './hooks';

describe('visitor request lifecycle', () => {
  it('aborts on reset and does not restore content when an old request resolves late', async () => {
    const { result } = renderHook(() => useRequest<string>());
    let finish!: (value: string) => void;
    let signal: AbortSignal | undefined;
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.run((incoming) => {
        signal = incoming;
        return new Promise((resolve) => { finish = resolve; });
      });
    });
    expect(result.current.busy).toBe(true);
    act(() => result.current.reset());
    expect(signal?.aborted).toBe(true);
    await act(async () => { finish('previous visitor content'); await pending; });
    expect(result.current.data).toBeNull();
    expect(result.current.busy).toBe(false);
  });

  it('aborts a running request when its demo unmounts', () => {
    const { result, unmount } = renderHook(() => useRequest<string>());
    let signal: AbortSignal | undefined;
    act(() => { void result.current.run((incoming) => { signal = incoming; return new Promise(() => {}); }); });
    unmount();
    expect(signal?.aborted).toBe(true);
  });
});
