import { useId, useLayoutEffect, useRef } from "react";
import type { BodyShapeDefinition, FaceDefinition, RigFrame } from "@concors/supervisor-character";

/**
 * The silhouette is the text colour at 30%: one light grey in every tile, chosen or not, on which a
 * face's black parts keep at least 3:1 in light and dark (3.19:1 at worst, on an unchosen dark tile).
 */
const GLYPH_OPACITY = 0.3;

/** Face geometry is authored around this point of the 240 design frame (the package's face space). */
const FACE_ORIGIN = { x: 120, y: 117 };

/** A face at rest: eyes open, looking ahead, no blink, the body still. */
const REST_EYE = {
  open: 1,
  smile: 0,
  slant: 0,
  focus: 0,
  scale: 1,
  squash: 0,
  dx: 0,
  dy: 0,
  px: 0,
  py: 0,
  spin: 0,
  detail: 1,
};
const REST_FRAME: RigFrame = {
  pose: { l: REST_EYE, r: REST_EYE, pupil: 1, spacing: 0, tilt: 0 },
  blinkL: 0,
  blinkR: 0,
  gaze: { x: 0, y: 0 },
  follow: { x: 0, y: 0 },
  body: { x: 0, y: 0, rot: 0, sx: 1, sy: 1 },
  turn: { yaw: 0, pitch: 0, lean: 0 },
};

/**
 * A body's front-view silhouette in the current text colour at `GLYPH_OPACITY`, as static SVG (no
 * WebGL, no animation): one shape, so there are no seams. With a face, that face's eyes sit on it at rest where the character draws them: the
 * body's `face.center`, at its `face.scale`.
 */
export function BodyGlyph({
  shape,
  face,
  size,
  opacity = GLYPH_OPACITY,
}: {
  shape: BodyShapeDefinition;
  face?: FaceDefinition | undefined;
  size: number;
  /** The fill's opacity: the tiles' 30% unless given. */
  opacity?: number;
}) {
  const { path, box } = shape.outline;
  const { center, scale } = shape.face;
  // The frame is cropped to the body's own box, square, so every silhouette fills its tile alike.
  const side = Math.max(box.w, box.h);
  const x = box.x + box.w / 2 - side / 2;
  const y = box.y + box.h / 2 - side / 2;
  return (
    <svg
      viewBox={`${x} ${y} ${side} ${side}`}
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      overflow="visible"
      data-body-glyph={shape.id}
      data-face-glyph={face?.id}
    >
      <path
        d={path}
        transform={`translate(${box.x} ${box.y})`}
        fill="currentColor"
        fillOpacity={opacity}
      />
      {/* The eyes, fully opaque on top. */}
      {face && (
        <g
          transform={`translate(${center.x} ${center.y}) scale(${scale}) translate(${-FACE_ORIGIN.x} ${-FACE_ORIGIN.y})`}
        >
          <RestingFace face={face} />
        </g>
      )}
    </svg>
  );
}

/** The face's own drawing, built once by its driver and posed at rest. */
function RestingFace({ face }: { face: FaceDefinition }) {
  const ref = useRef<SVGGElement>(null);
  const uid = `bot-face-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  useLayoutEffect(() => {
    const group = ref.current;
    if (!group) return;
    const driver = face.create(group, uid);
    driver.apply(REST_FRAME);
    return () => driver.root.remove();
  }, [face, uid]);
  return <g ref={ref} />;
}
