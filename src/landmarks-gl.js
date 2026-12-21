import { drawSkyObject } from "./sky-objects.js";

// The Canvas fallback and GPU path share the sector choreography. Send
// ellipses as angular ranges and lights as oriented quads, never as bitmaps.
const vertex = `#version 300 es
layout(location=0) in vec4 axes;
layout(location=1) in vec4 origin;
layout(location=2) in vec4 paint;
layout(location=3) in vec4 shape;
uniform vec2 view;
out vec2 uv;
flat out vec4 tint;
flat out int kind;
void main() {
  kind = int(origin.z);
  tint = paint;
  mat2 basis = mat2(axes.xy,axes.zw);
  float side = float(gl_VertexID & 1)*2.-1.;
  vec2 p;
  if (kind == 1) {
    float a = shape.z + shape.w * float(gl_VertexID/2)/32.;
    vec2 radial = vec2(cos(a),sin(a));
    p = radial*(shape.xy + side*origin.w*.75);
    uv = vec2(0.,side);
  } else {
    uv = vec2(float(gl_VertexID/2)*2.-1.,side);
    p = uv;
  }
  vec2 pos = origin.xy + basis*p;
  gl_Position = vec4(pos/view*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
}`;
const fragment = `#version 300 es
precision highp float;
in vec2 uv;
flat in vec4 tint;
flat in int kind;
out vec4 color;
void main() {
  float d = length(uv);
  vec3 rgb = tint.rgb;
  float opacity = tint.a;
  if (kind == 0) opacity *= max(0.,max(1.-2.51*d,.521*(1.-d)));
  else if (kind <= 3) {
    opacity *= 1.-smoothstep(.33,1.,abs(uv.y));
    if (kind == 2) opacity *= .5-.5*uv.x;
  } else if (kind == 4) {
    rgb = mix(vec3(1.,.99,.92),vec3(1.,.91,.73),min(1.,d/.72));
    rgb = mix(rgb,tint.rgb,smoothstep(.72,1.,d));
    opacity *= 1.-smoothstep(.95,1.,d);
  } else if (kind == 5) {
    float edge = .84+.10*sin(7.*atan(uv.y,uv.x));
    opacity *= 1.-smoothstep(edge-.08,edge+.08,d);
    rgb = mix(vec3(.83,.66,.52),vec3(.11,.09,.16),smoothstep(-1.45,.4,uv.x+uv.y));
  } else {
    opacity *= 1.-smoothstep(.98,1.,d);
  }
  color = vec4(rgb*opacity,kind >= 5 ? opacity : 0.);
}`;

export function createLandmarks(gl, compile) {
  const program = compile(vertex, fragment);
  if (!program) return;
  const view = gl.getUniformLocation(program,"view");
  const colors = new Map();
  const stack = new Float64Array(6 * 8);
  let depth = 0, a = 1, b = 0, c = 0, d = 1, x = 0, y = 0;
  const batches = [4, 66, 4].map(vertices => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffer = gl.createBuffer();
    const data = new Float32Array(512 * 16);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 64, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }
    return { vao, buffer, vertices, data, used: 0 };
  });
  function add(kind, px, py, u, v, r, s, color, alpha, width=0, rx=0, ry=0, angle=0, sweep=0) {
    const batch = batches[kind === 1 ? 1 : kind >= 5 ? 2 : 0];
    const data = batch.data;
    let i = batch.used;
    if (i >= data.length || alpha <= 0) return;
    const rgb = colors.get(color) ?? parseInt(color.slice(1), 16);
    if (!colors.has(color)) colors.set(color, rgb);
    data[i++] = a*u+c*v; data[i++] = b*u+d*v;
    data[i++] = a*r+c*s; data[i++] = b*r+d*s;
    data[i++] = x+a*px+c*py; data[i++] = y+b*px+d*py;
    data[i++] = kind; data[i++] = width;
    data[i++] = (rgb >> 16)/255; data[i++] = ((rgb >> 8)&255)/255;
    data[i++] = (rgb&255)/255; data[i++] = alpha;
    data[i++] = rx; data[i++] = ry; data[i++] = angle; data[i++] = sweep;
    batch.used = i;
  }
  const brush = {
    save() {
      stack[depth++] = a; stack[depth++] = b; stack[depth++] = c;
      stack[depth++] = d; stack[depth++] = x; stack[depth++] = y;
    },
    restore() {
      y = stack[--depth]; x = stack[--depth]; d = stack[--depth];
      c = stack[--depth]; b = stack[--depth]; a = stack[--depth];
    },
    translate(u,v) { x += a*u+c*v; y += b*u+d*v; },
    scale(u,v) { a *= u; b *= u; c *= v; d *= v; },
    rotate(t) {
      const co = Math.cos(t), si = Math.sin(t), oldA = a, oldB = b;
      a = a*co+c*si; b = b*co+d*si;
      c = c*co-oldA*si; d = d*co-oldB*si;
    },
    light(px,py,radius,color,alpha,kind=0) {
      add(kind,px,py,radius,0,0,radius,color,alpha);
    },
    ring(rx,ry,angle,sweep,color,alpha,width) {
      add(1,0,0,1,0,0,1,color,alpha,width,rx,ry,angle,sweep);
    },
    beam(px,py,dx,dy,color,alpha,width,solid=false) {
      const k = .75*width / Math.max(.001,Math.hypot(dx,dy));
      add(solid ? 3 : 2,px-dx*.5,py-dy*.5,-dx*.5,-dy*.5,-dy*k,dx*k,color,alpha);
    },
  };
  let previous;
  return (system, field) => {
    const [w,h,,,time,,,px,py,scale] = field;
    if (previous !== field) {
      previous = field;
      for (const batch of batches) batch.used = 0;
      drawSkyObject(brush,system,px,py,scale,time,false);
      for (const { buffer, data, used } of batches) {
        if (!used) continue;
        gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
        gl.bufferSubData(gl.ARRAY_BUFFER,0,data,0,used);
      }
    }
    gl.useProgram(program);
    gl.uniform2f(view,w,h);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    for (const {vao,vertices,used} of batches) {
      if (!used) continue;
      gl.bindVertexArray(vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,vertices,used/16);
    }
    gl.blendFunc(gl.ONE,gl.ONE);
  };
}
