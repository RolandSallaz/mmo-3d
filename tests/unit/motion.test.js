import test from "node:test";
import assert from "node:assert/strict";
import { interpolateMotion, sampleMotion } from "../../src/motion.js";

test("interpolation retains the last sixteen updates and resets across jumps", () => {
  const sprite = {};
  for (let i=0; i<100; i++) sampleMotion(sprite, { x:i, y:-i }, i);
  interpolateMotion(sprite,0);
  assert.equal(sprite.x,84);
  interpolateMotion(sprite,98.5);
  assert.equal(sprite.y,-98.5);
  sampleMotion(sprite,{x:200,y:40},99);
  interpolateMotion(sprite,99);
  assert.equal(sprite.x,200);
  sampleMotion(sprite,{x:300,y:0},101,true);
  interpolateMotion(sprite,95);
  assert.equal(sprite.x,300);
  sampleMotion(sprite,{x:22,y:0},4);
  assert.equal(sprite.x,22);
});

test("interpolation wraps headings across the shortest arc", () => {
  const sprite = {};
  sampleMotion(sprite,{x:0,y:0,heading:Math.PI-.1},10);
  sampleMotion(sprite,{x:0,y:0,heading:-Math.PI+.1},20);
  interpolateMotion(sprite,15);
  assert.ok(Math.abs(sprite.heading-Math.PI)<1e-8);
});
