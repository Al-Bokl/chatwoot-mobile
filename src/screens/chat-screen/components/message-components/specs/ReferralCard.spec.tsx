import React from 'react';
import renderer, { act } from 'react-test-renderer';

import { ReferralCard } from '../ReferralCard';
import { openURL } from '@/utils/urlUtils';

jest.mock('@/utils/urlUtils', () => ({
  openURL: jest.fn(),
}));

// components-next pulls react-native-reanimated (native worklets) which cannot
// load under jest — same reason ConversationFilterBar.spec mocks this barrel.
// A host tag renders props (including testID passthrough) without the native dep.
jest.mock('@/components-next', () => ({
  Icon: 'View',
}));

const mockedOpenURL = openURL as jest.Mock;

const imageAd = {
  sourceType: 'ad',
  sourceId: '52558118838064',
  ref: 'campaign1',
  sourceUrl: 'https://facebook.com/271086052744250_123',
  headline: 'Winter Sale',
  mediaType: 'image',
  thumbnailUrl: 'https://scontent.xx.fbcdn.net/ad.jpg',
};

describe('ReferralCard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders media, headline, and label for an image ad', () => {
    let tree: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<ReferralCard referral={imageAd} />);
    });
    const root = tree!.root;
    expect(root.findByProps({ testID: 'referral-card' })).toBeTruthy();
    expect(root.findByProps({ testID: 'referral-card-media' }).props.source).toEqual({
      uri: 'https://scontent.xx.fbcdn.net/ad.jpg',
    });
    expect(root.findByProps({ testID: 'referral-card-headline' }).props.children).toBe(
      'Winter Sale',
    );
    expect(root.findByProps({ testID: 'referral-card-label' })).toBeTruthy();
    expect(root.findAllByProps({ testID: 'referral-card-play-badge' })).toHaveLength(0);
  });

  it('shows a play badge for video ads and still uses the thumbnail', () => {
    let tree: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <ReferralCard
          referral={{
            ...imageAd,
            mediaType: 'video',
            videoUrl: 'https://scontent.xx.fbcdn.net/video-thumb.jpg',
          }}
        />,
      );
    });
    const root = tree!.root;
    expect(root.findByProps({ testID: 'referral-card-play-badge' })).toBeTruthy();
    expect(root.findByProps({ testID: 'referral-card-media' }).props.source).toEqual({
      uri: 'https://scontent.xx.fbcdn.net/ad.jpg',
    });
  });

  it('renders a text-only card without media', () => {
    let tree: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <ReferralCard referral={{ sourceType: 'ad', sourceId: '7', headline: 'Text only' }} />,
      );
    });
    const root = tree!.root;
    expect(root.findByProps({ testID: 'referral-card-headline' }).props.children).toBe('Text only');
    expect(root.findAllByProps({ testID: 'referral-card-media' })).toHaveLength(0);
  });

  it('drops the link for unsafe URLs but keeps the headline', () => {
    let tree: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <ReferralCard referral={{ ...imageAd, sourceUrl: 'javascript:alert(1)' }} />,
      );
    });
    const root = tree!.root;
    expect(root.findByProps({ testID: 'referral-card-headline' })).toBeTruthy();
    expect(root.findByProps({ testID: 'referral-card-link' }).props.onPress).toBeUndefined();
  });

  it('opens the ad URL when the card is pressed', () => {
    let tree: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<ReferralCard referral={imageAd} />);
    });
    act(() => {
      tree!.root.findByProps({ testID: 'referral-card-link' }).props.onPress();
    });
    expect(mockedOpenURL).toHaveBeenCalledWith({
      URL: 'https://facebook.com/271086052744250_123',
    });
  });

  it('hides the media when the image fails to load', () => {
    let tree: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<ReferralCard referral={imageAd} />);
    });
    const root = tree!.root;
    act(() => {
      root.findByProps({ testID: 'referral-card-media' }).props.onError();
    });
    expect(root.findAllByProps({ testID: 'referral-card-media' })).toHaveLength(0);
    expect(root.findByProps({ testID: 'referral-card-headline' })).toBeTruthy();
  });
});
