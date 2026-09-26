import type { TransformsStyle } from 'react-native';

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

// RN 0.86 types allow `transform` to be a string; the anchor-point math below only
// applies to array form, so narrow once and work with a mutable copy.
type TransformEntry = Exclude<TransformsStyle['transform'], string | undefined>[number];
type TransformList = TransformEntry[];

const isValidSize = (size: Size): boolean => {
  'worklet';
  return size && size.width > 0 && size.height > 0;
};

const defaultAnchorPoint = { x: 0.5, y: 0.5 };

export const withAnchorPoint = (transform: TransformsStyle, anchorPoint: Point, size: Size) => {
  'worklet';
  if (!isValidSize(size)) {
    return transform;
  }

  const rawTransform = transform.transform;
  if (!rawTransform) {
    return transform;
  }
  if (typeof rawTransform === 'string') {
    return { transform: rawTransform };
  }
  let injectedTransform: TransformList = [...rawTransform];

  if (anchorPoint.x !== defaultAnchorPoint.x && size.width) {
    const shiftTranslateX: TransformList = [];

    // shift before rotation
    shiftTranslateX.push({
      translateX: size.width * (anchorPoint.x - defaultAnchorPoint.x),
    });
    injectedTransform = [...shiftTranslateX, ...injectedTransform];
    // shift after rotation
    injectedTransform.push({
      translateX: size.width * (defaultAnchorPoint.x - anchorPoint.x),
    });
  }

  if (anchorPoint.y !== defaultAnchorPoint.y && size.height) {
    const shiftTranslateY: TransformList = [];
    // shift before rotation
    shiftTranslateY.push({
      translateY: size.height * (anchorPoint.y - defaultAnchorPoint.y),
    });
    injectedTransform = [...shiftTranslateY, ...injectedTransform];
    // shift after rotation
    injectedTransform.push({
      translateY: size.height * (defaultAnchorPoint.y - anchorPoint.y),
    });
  }

  return { transform: injectedTransform };
};
