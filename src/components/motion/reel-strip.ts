/*
 * The selected-work film strip in plain WebGL2: one grid, one shader, one
 * texture per project. Three.js would add 140 KB right under the hero for a
 * scene with no depth, lights, or camera.
 */

export type StripGeometry = {
  /** Stage size, and the resting center panel inside it, in CSS pixels. */
  readonly width: number;
  readonly height: number;
  readonly panelWidth: number;
  readonly panelHeight: number;
  readonly centerY: number;
  readonly gap: number;
  /** Extra height at the stage edges, as a share of the panel height. */
  readonly flare: number;
};

export type Strip = {
  readonly setGeometry: (geometry: StripGeometry) => void;
  /** Replaces one panel's picture; `gray` drops its color, as the page does. */
  readonly setPicture: (panel: number, source: TexImageSource, gray: boolean) => void;
  /** `wave` runs from -1 to 1; `hidden` is a panel whose shot is in the modal. */
  readonly draw: (position: number, wave: number, hidden: number | null) => void;
  readonly dispose: () => void;
};

const COLUMNS = 96;
const ROWS = 6;
/** Sideways stretch at the stage edge, as a share of the flared zone. */
const STRETCH = 0.14;
/** Height of the ripple, as a share of the panel height. */
const WAVE = 0.15;

const VERTEX = `#version 300 es
in vec2 corner;
uniform vec2 stage;
uniform vec4 panel; // width, height, center y, pitch
uniform float place;
uniform float flare;
uniform float wave;
out vec2 uv;
out float away;
out float tall;
void main() {
  float s = place * panel.w + (corner.x - 0.5) * panel.x;
  float half_ = stage.x * 0.5;
  float flat_ = panel.x * 0.5;
  float room = max(half_ - flat_, 1.0);
  float t = max(0.0, abs(s) - flat_) / room;
  float x = s + sign(s) * room * ${STRETCH} * t * t;
  tall = panel.y * (1.0 + flare * t * t);
  float ripple = -wave * ${WAVE} * panel.y * sin(6.2832 * 0.9 * x / stage.x);
  float y = panel.z + ripple + (corner.y - 0.5) * tall;
  uv = corner;
  away = t;
  gl_Position = vec4(x / half_, 1.0 - 2.0 * y / stage.y, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in vec2 uv;
in float away;
in float tall;
uniform sampler2D picture;
uniform vec2 crop;
uniform float loaded;
uniform float gray;
uniform vec2 anchor;
out vec4 color;
void main() {
  vec3 shot = texture(picture, anchor * (1.0 - crop) + uv * crop).rgb;
  shot = mix(shot, vec3(dot(shot, vec3(0.2126, 0.7152, 0.0722))), gray);
  vec3 c = mix(vec3(0.075), shot, loaded);
  float turn = min(away, 1.0);
  c *= 1.0 - 0.42 * smoothstep(0.0, 1.0, turn);
  // The rim catches a little light where the strip bends.
  float rim = 1.0 - smoothstep(0.0, 1.6, min(uv.y, 1.0 - uv.y) * tall);
  c = mix(c, vec3(0.62), rim * 0.6 * min(turn * 4.0, 1.0));
  color = vec4(c, 1.0);
}`;

function compile(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

/** Null when WebGL2 is missing; the page's own frames then stay in charge. */
export function createStrip(
  canvas: HTMLCanvasElement,
  count: number,
  /** Where each panel's crop is anchored: 0 is left or top, 0.5 the middle. */
  anchorX: number,
): Strip | null {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: true });
  if (!gl) return null;
  const program = compile(gl);
  if (!program) return null;
  gl.useProgram(program);
  const at = Object.fromEntries(
    ["stage", "panel", "place", "flare", "wave", "crop", "loaded", "gray", "anchor"].map((name) => [
      name,
      gl.getUniformLocation(program, name),
    ]),
  );

  const corners = new Float32Array((COLUMNS + 1) * (ROWS + 1) * 2);
  const faces = new Uint16Array(COLUMNS * ROWS * 6);
  let corner = 0;
  let face = 0;
  for (let row = 0; row <= ROWS; row += 1) {
    for (let column = 0; column <= COLUMNS; column += 1) {
      if (row < ROWS && column < COLUMNS) {
        const a = corner / 2;
        const b = a + COLUMNS + 1;
        faces.set([a, a + 1, b, a + 1, b + 1, b], face);
        face += 6;
      }
      corners.set([column / COLUMNS, row / ROWS], corner);
      corner += 2;
    }
  }
  const buffers = [gl.createBuffer(), gl.createBuffer()];
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers[0]);
  gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers[1]);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, faces, gl.STATIC_DRAW);
  const location = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);

  const pictures = Array.from({ length: count }, () => ({
    texture: gl.createTexture(),
    ratio: 0,
    gray: false,
  }));
  let geometry: StripGeometry | null = null;

  return {
    setGeometry(next) {
      geometry = next;
      const ratio = Math.min(window.devicePixelRatio, 2);
      canvas.width = Math.round(next.width * ratio);
      canvas.height = Math.round(next.height * ratio);
      gl.viewport(0, 0, canvas.width, canvas.height);
    },
    setPicture(panel, source, gray) {
      const picture = pictures[panel];
      gl.bindTexture(gl.TEXTURE_2D, picture.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const extra = gl.getExtension("EXT_texture_filter_anisotropic");
      if (extra) gl.texParameterf(gl.TEXTURE_2D, extra.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      const { width, height } = source as ImageBitmap;
      picture.ratio = width / height;
      picture.gray = gray;
    },
    draw(position, wave, hidden) {
      if (!geometry) return;
      const { width, height, panelWidth, panelHeight, centerY, gap, flare } = geometry;
      const pitch = panelWidth + gap;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(at.stage, width, height);
      gl.uniform4f(at.panel, panelWidth, panelHeight, centerY, pitch);
      gl.uniform1f(at.flare, flare);
      gl.uniform1f(at.wave, wave);
      gl.uniform2f(at.anchor, anchorX, 0);
      const reach = Math.ceil((width / 2 + panelWidth / 2) / pitch);
      const middle = Math.round(position);
      for (let slot = middle - reach; slot <= middle + reach; slot += 1) {
        // The ends join up, so the strip always fills the stage.
        const index = ((slot % count) + count) % count;
        const picture = pictures[index];
        const wanted = panelWidth / panelHeight;
        const ratio = picture.ratio || wanted;
        gl.bindTexture(gl.TEXTURE_2D, picture.texture);
        gl.uniform1f(at.place, slot - position);
        gl.uniform2f(at.crop, Math.min(1, wanted / ratio), Math.min(1, ratio / wanted));
        gl.uniform1f(at.loaded, picture.ratio && index !== hidden ? 1 : 0);
        gl.uniform1f(at.gray, picture.gray ? 1 : 0);
        gl.drawElements(gl.TRIANGLES, faces.length, gl.UNSIGNED_SHORT, 0);
      }
    },
    dispose() {
      pictures.forEach(({ texture }) => gl.deleteTexture(texture));
      buffers.forEach((buffer) => gl.deleteBuffer(buffer));
      gl.deleteProgram(program);
    },
  };
}

/** Strip coordinate (from the stage center) to screen, as the shader does it. */
export function stripToScreen(along: number, { width, panelWidth }: StripGeometry) {
  const room = Math.max(width / 2 - panelWidth / 2, 1);
  const t = Math.max(0, Math.abs(along) - panelWidth / 2) / room;
  return along + Math.sign(along) * room * STRETCH * t * t;
}
