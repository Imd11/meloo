import { describe, it, expect, vi } from 'vitest';
import { StatusTracker } from './statusTracker';

describe('StatusTracker', () => {
  it('initializes all platforms as pending', () => {
    const tracker = new StatusTracker();
    tracker.init(['weibo', 'twitter']);
    expect(tracker.get('weibo')).toEqual({ state: 'pending' });
    expect(tracker.get('twitter')).toEqual({ state: 'pending' });
  });

  it('updates status and notifies listeners', () => {
    const tracker = new StatusTracker();
    tracker.init(['weibo']);
    const listener = vi.fn();
    tracker.onUpdate(listener);
    tracker.update('weibo', { state: 'success' });
    expect(listener).toHaveBeenCalledWith('weibo', { state: 'success' });
  });

  it('reports completion when all platforms are done', () => {
    const tracker = new StatusTracker();
    tracker.init(['weibo', 'twitter']);
    expect(tracker.isComplete()).toBe(false);
    tracker.update('weibo', { state: 'success' });
    expect(tracker.isComplete()).toBe(false);
    tracker.update('twitter', { state: 'failed', error: 'timeout' });
    expect(tracker.isComplete()).toBe(true);
  });

  it('unsubscribes listener', () => {
    const tracker = new StatusTracker();
    tracker.init(['weibo']);
    const listener = vi.fn();
    const unsub = tracker.onUpdate(listener);
    unsub();
    tracker.update('weibo', { state: 'success' });
    expect(listener).not.toHaveBeenCalled();
  });
});
