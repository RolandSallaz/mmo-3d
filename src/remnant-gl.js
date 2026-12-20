// One filament per instance. The first two quads are its halo and radial
// tail. The remaining sixteen quads trace the moving shock front.
const vertex = `#version 300 es
uniform vec4 transform;
uniform float time;
out vec2 uv;
flat out vec3 tint;
flat out int shape;
const vec2 corners[6] = vec2[6](vec2(0,-1),vec2(1,-1),vec2(1,1),vec2(0,-1),vec2(1,1),vec2(0,1));

vec2 point(float a, float r, float i, float j) {
  float angle = a + j*.025;
  float radius = r + .62*j*sin(i) + 3.*sin(j*.66+time+i) + sin(i*j);
  return radius * vec2(1.37*cos(angle),sin(angle));
}
void main() {
  float i = float(gl_InstanceID);
  float a = i*2.4+time*.04+.14*sin(i*19.7);
  float r = 62.+13.*sin(3.*a)+8.*cos(i*38.+time*.38);
  vec2 origin = r*vec2(1.37*cos(a),sin(a));
  int quad = gl_VertexID/6;
  shape = min(quad,2);
  uv = corners[gl_VertexID%6];
  vec2 p;
  if (gl_InstanceID >= 90) {
    if (quad > 0) {
      gl_Position = vec4(2.,2.,0.,1.);
      return;
    }
    uv.x = 2.*uv.x-1.;
    p = uv*(i == 90. ? 42. : 7.);
    tint = i == 90. ? vec3(1.,.612,.137)*.53 : vec3(1.,.933,.675)*.87;
  } else if (quad == 0) {
    uv.x = 2.*uv.x-1.;
    p = origin + uv*34.;
    tint = vec3(1.,.467,.192)*.22;
  } else {
    vec2 start = origin, end = origin*vec2(.51,.47);
    float width = 1.3;
    tint = vec3(1.,.824,.412)*.34;
    if (quad >= 2) {
      start = point(a,r,i,float(quad-2));
      end = point(a,r,i,float(quad-1));
      width = .65+.42*cos(i);
      tint = (gl_InstanceID%3 == 0 ? vec3(1.,.855,.545) : vec3(1.,.565,.2))*.38;
    }
    vec2 d = end-start;
    vec2 normal = vec2(-d.y,d.x)/max(.001,length(d));
    p = mix(start,end,uv.x)+normal*uv.y*width*.75;
  }
  p = mat2(.928665,.37092,-.37092,.928665)*p;
  gl_Position = vec4((transform.xy + p*transform.zw)*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
}`;

const fragment = `#version 300 es
precision highp float;
in vec2 uv;
flat in vec3 tint;
flat in int shape;
out vec4 color;
void main() {
  float d = length(uv);
  float coverage = shape == 0 ? max(0.,max(1.-2.51*d,.521*(1.-d)))
    : (1.-smoothstep(.33,1.,abs(uv.y))) * (shape == 1 ? 1.-uv.x : 1.);
  color = vec4(tint*coverage,0.);
}`;

export function createRemnantPass(gl, compile) {
  const program = compile(vertex, fragment);
  if (!program) return;
  const transform = gl.getUniformLocation(program, "transform");
  const time = gl.getUniformLocation(program, "time");
  return (field, t) => {
    const [w, h, , , , , , x, y, scale] = field;
    gl.useProgram(program);
    gl.uniform4f(transform, x/w, y/h, scale/w, scale/h);
    gl.uniform1f(time, t);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 18*6, 92);
  };
}
