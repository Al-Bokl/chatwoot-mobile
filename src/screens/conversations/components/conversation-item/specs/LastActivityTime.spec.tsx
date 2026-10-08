import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { LastActivityTime } from '../LastActivityTime';

jest.mock('@/components-next/native-components', () => {
  const { View: MockView } = jest.requireActual('react-native');
  return { NativeView: MockView };
});

describe('LastActivityTime', () => {
  const baseNow = 1791422000 * 1000; // ms

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(baseNow);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders relative time on initial mount', () => {
    // 6 minutes ago (360 seconds)
    const timestamp6m = (baseNow - 360 * 1000) / 1000;
    let root: renderer.ReactTestRenderer;
    act(() => {
      root = renderer.create(<LastActivityTime timestamp={timestamp6m} />);
    });

    expect(root!.toJSON()).toMatchSnapshot();
    const textInstance = root!.root.findByType(Text);
    expect(textInstance.props.children).toBe('6m');
  });

  it('immediately updates relative time when recycled with a new timestamp prop without waiting for timer', () => {
    // FlashList recycling simulation:
    // Initial conversation mounted: 6 minutes ago
    const timestamp6m = (baseNow - 360 * 1000) / 1000;
    let root: renderer.ReactTestRenderer;
    act(() => {
      root = renderer.create(<LastActivityTime timestamp={timestamp6m} />);
    });

    const textInstance = root!.root.findByType(Text);
    expect(textInstance.props.children).toBe('6m');

    // Row is recycled for a conversation from 2 hours ago (7200 seconds)
    const timestamp2h = (baseNow - 7200 * 1000) / 1000;
    act(() => {
      root.update(<LastActivityTime timestamp={timestamp2h} />);
    });

    // Before the fix, useState retained '6m' because useState does not re-run on prop change,
    // and useEffect scheduled a timer for 1 hour.
    // With the fix, formatShortRelativeTime(timestamp) is derived directly on render.
    expect(textInstance.props.children).toBe('2h');
  });

  it('re-renders when scheduled tick timer fires as time advances', () => {
    // 59 seconds ago -> displays 'now' (or < 60s)
    const timestamp = (baseNow - 59 * 1000) / 1000;
    let root: renderer.ReactTestRenderer;
    act(() => {
      root = renderer.create(<LastActivityTime timestamp={timestamp} />);
    });

    const textInstance = root!.root.findByType(Text);
    expect(textInstance.props.children).toBe('now');

    // Advance clock by 2 minutes
    act(() => {
      jest.advanceTimersByTime(120 * 1000);
    });

    expect(textInstance.props.children).toBe('2m');
  });

  it('cleans up timer on unmount', () => {
    const timestamp = (baseNow - 360 * 1000) / 1000;
    let root: renderer.ReactTestRenderer;
    act(() => {
      root = renderer.create(<LastActivityTime timestamp={timestamp} />);
    });

    expect(jest.getTimerCount()).toBeGreaterThan(0);

    act(() => {
      root.unmount();
    });

    expect(jest.getTimerCount()).toBe(0);
  });
});
