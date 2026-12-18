// Body outline over the camera picture: the main joints and the bones between them.
// Fed through a ref (`show`), so a new pose re-renders only this layer, not the screen around it.

import React, { forwardRef, memo, useImperativeHandle, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

// BlazePose indices: shoulders 11/12, elbows 13/14, wrists 15/16, hips 23/24, knees 25/26, ankles 27/28.
const BONES = [
  [11, 12],
  [11, 23],
  [12, 24],
  [23, 24],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [23, 25],
  [25, 27],
  [24, 26],
  [26, 28],
];
const JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const MIN_VISIBILITY = 0.5;
const JOINT_RADIUS = 4;
const BONE_WIDTH = 3;

/**
 * Maps a point normalized in the upright frame to the view, the way the preview fills it
 * ("cover": scaled to fill, centered, edges cropped).
 */
function coverMapper(frameWidth, frameHeight, viewWidth, viewHeight) {
  const scale = Math.max(viewWidth / frameWidth, viewHeight / frameHeight);
  const offsetX = (viewWidth - frameWidth * scale) / 2;
  const offsetY = (viewHeight - frameHeight * scale) / 2;
  return (p) => [offsetX + p.x * frameWidth * scale, offsetY + p.y * frameHeight * scale];
}

const isSeen = (p) => p != null && (p.visibility ?? 1) >= MIN_VISIBILITY;
const fixed = (n) => n.toFixed(1);

function buildPaths(pose, layout) {
  const { landmarks, width, height } = pose;
  if (!width || !height) return null;
  const toView = coverMapper(width, height, layout.width, layout.height);
  let bones = '';
  for (const [a, b] of BONES) {
    const pa = landmarks[a];
    const pb = landmarks[b];
    if (!isSeen(pa) || !isSeen(pb)) continue;
    const [ax, ay] = toView(pa);
    const [bx, by] = toView(pb);
    bones += `M${fixed(ax)} ${fixed(ay)}L${fixed(bx)} ${fixed(by)}`;
  }
  let joints = '';
  for (const i of JOINTS) {
    const p = landmarks[i];
    if (!isSeen(p)) continue;
    const [x, y] = toView(p);
    // A circle as two arcs.
    joints += `M${fixed(x - JOINT_RADIUS)} ${fixed(y)}a${JOINT_RADIUS} ${JOINT_RADIUS} 0 1 0 ${JOINT_RADIUS * 2} 0a${JOINT_RADIUS} ${JOINT_RADIUS} 0 1 0 ${-JOINT_RADIUS * 2} 0`;
  }
  return { bones, joints };
}

/**
 * @param {{boneColor: string, jointColor: string}} props
 * Ref: `show(landmarks | null, frameWidth, frameHeight)`.
 */
export const PoseSkeleton = memo(
  forwardRef(function PoseSkeleton({ boneColor, jointColor }, ref) {
    const [layout, setLayout] = useState(null);
    const [pose, setPose] = useState(null);

    useImperativeHandle(
      ref,
      () => ({
        show: (landmarks, width, height) => setPose(landmarks ? { landmarks, width, height } : null),
      }),
      []
    );

    const paths = layout && pose ? buildPaths(pose, layout) : null;
    return (
      <View
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        onLayout={(e) => setLayout(e.nativeEvent.layout)}
      >
        {paths ? (
          <Svg width={layout.width} height={layout.height}>
            {paths.bones ? (
              <Path d={paths.bones} stroke={boneColor} strokeWidth={BONE_WIDTH} strokeLinecap="round" fill="none" />
            ) : null}
            {paths.joints ? <Path d={paths.joints} fill={jointColor} /> : null}
          </Svg>
        ) : null}
      </View>
    );
  })
);
