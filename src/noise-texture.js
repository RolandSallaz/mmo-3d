// A bilinear lookup interpolates four lattice points. Green contains the next
// slice in Z so the planet shader can interpolate all eight with one fetch.
const side = 256;
const pixels = new Uint8Array(side * side * 4);
let seed = 0x51a7;
for (let i = 0; i < pixels.length; i += 4) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  pixels[i] = seed >>> 24;
  pixels[i + 3] = 255;
}
for (let y = 0; y < side; y++) {
  for (let x = 0; x < side; x++) {
    const next = ((y + 17) % side) * side + (x + 37) % side;
    pixels[(y * side + x) * 4 + 1] = pixels[next * 4];
  }
}

export function bindNoiseTexture(gl, program) {
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, side, side, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.uniform1i(gl.getUniformLocation(program, "lattice"), 1);
  gl.activeTexture(gl.TEXTURE0);
}
