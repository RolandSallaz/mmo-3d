// Low-resolution, time-varying density field. The full-size stars stay sharp on Canvas.
const fragment = `#version 300 es
precision highp float;
uniform vec2 aspect, origin;
uniform float time;
uniform vec3 lens;
uniform int zone;
in vec2 uv;
out vec4 color;
float hash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(.1031,.1030,.0973));
  q += dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float gas(vec2 p) {
  float d=0., a=.52;
  for(int i=0;i<5;i++){
    d+=a*noise(p);
    p=mat2(1.62,1.23,-1.23,1.62)*p+13.4;
    a*=.5;
  }
  return d;
}
void main() {
  vec2 p=(uv-.5)*aspect+origin;
  if(zone==3) {
    vec2 delta=(uv-lens.xy)*aspect;
    float r2=max(dot(delta,delta),.00001);
    p-=delta*min(1.7,lens.z*lens.z/r2);
  }
  vec2 drift=vec2(time*.019,-time*.011);
  vec2 flow=vec2(gas(p*1.7+drift),gas(p*2.1-drift+5.));
  float d=gas(p*2.6+1.9*flow+drift);
  float veil=smoothstep(.22,.8,d);
  float edge=pow(max(0.,1.-abs(d-.59)*6.),3.)*flow.y;
  vec3 cold=vec3(.11,.18,.58), hot=vec3(.65,.24,.84);
  if(zone==1) {
    cold=vec3(.02,.23,.49); hot=vec3(.1,.94,.79);
    float band=(uv.y-.67)+.17*sin(p.x*4.+time*.13)+.18*(flow.x-.5);
    edge+=exp(-abs(band)*12.)*(.25+.75*noise(vec2(p.x*95.+time*.26,p.y*3.)));
  } else if(zone==2) {
    cold=vec3(.58,.065,.09); hot=vec3(1.,.51,.09);
  } else if(zone==3) {
    cold=vec3(.46,.018,.065); hot=vec3(.98,.11,.045);
  }
  float light=veil*(.32+.68*flow.x);
  if(zone==4) {
    cold=vec3(.02,.38,.32); hot=vec3(.21,.98,.46);
  }
  float rim=smoothstep(.15,.64,length((uv-.5)*vec2(.95,1.12)));
  float dust=gas(p*8.+flow*4.-drift);
  float filament=pow(max(0.,1.-abs(d+.13*dust-.66)*10.),4.);
  vec3 clouds=cold*light*.62+hot*(edge*.33+light*light*.58);
  clouds+=mix(hot,vec3(.85,.89,1.),.32)*filament*dust*.47;
  color=vec4(clouds*(.33+rim*1.16)*(.5+dust),1.);
}`;

export function createNebula() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false });
  if (!gl) return;
  let program, uniforms, last = -Infinity, previousZone;
  function compile() {
    program = gl.createProgram();
    function attach(type, source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    attach(gl.VERTEX_SHADER, `#version 300 es
      out vec2 uv;
      void main(){
        uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
        gl_Position=vec4(uv*2.-1.,0.,1.);
      }`);
    attach(gl.FRAGMENT_SHADER, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn("Nebula", gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      program = null;
      return;
    }
    gl.useProgram(program);
    uniforms = Object.fromEntries(["aspect","time","origin","zone","lens"].map(k => [k, gl.getUniformLocation(program,k)]));
    last = -Infinity;
  }
  compile();
  canvas.addEventListener("webglcontextlost", e => e.preventDefault());
  canvas.addEventListener("webglcontextrestored", compile);
  const cache = document.createElement("canvas");
  const ctx = cache.getContext("2d", { alpha: false });
  return (width, height, x, y, time, zone, quality, px, py, scaleFactor) => {
    if (!program || gl.isContextLost()) return;
    const steps = { medium: 256, high: 384, ultra: 560 };
    const scale = steps[quality] / Math.max(width, height);
    const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = cache.width = w;
      canvas.height = cache.height = h;
      gl.viewport(0, 0, w, h);
      last = -Infinity;
    }
    if (time - last >= (quality === "medium" ? .1 : .05) || zone !== previousZone) {
      last = time;
      previousZone = zone;
      gl.uniform2f(uniforms.aspect, width / height, 1);
      gl.uniform2f(uniforms.origin, x / 23000, -y / 23000);
      gl.uniform1f(uniforms.time, time);
      gl.uniform1i(uniforms.zone, zone);
      gl.uniform3f(uniforms.lens, px / width, 1 - py / height, 48 * scaleFactor / height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      ctx.drawImage(canvas, 0, 0);
    }
    return cache;
  };
}
