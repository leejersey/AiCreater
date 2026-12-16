import test from 'node:test';
import assert from 'node:assert/strict';
import {colorCount,difference,hints,lookOf} from '../src/render/aesthetics';
import type {DecodedPng} from '../src/render/ink';

/** A 192×108 picture: background with an optional filled box of `share` of the width, in `color`. */
function picture(background:[number,number,number],box?:{share:number;color:[number,number,number]}):DecodedPng{
 const width=192,height=108,pixels=Buffer.alloc(width*height*3);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const inBox=box&&x<width*box.share&&y<98;
  const [r,g,b]=inBox?box!.color:background;
  pixels.set([r,g,b],(y*width+x)*3);
 }
 return{width,height,channels:3,pixels};
}
const paper:[number,number,number]=[243,239,230];

test('ink, colors and stillness of pictures',()=>{
 const empty=picture(paper),half=picture(paper,{share:0.5,color:[20,20,20]});
 assert.equal(colorCount(empty),1);
 assert.equal(colorCount(half),2);
 assert.equal(difference(empty,empty),0);
 assert.ok(difference(empty,half)>0.2);
 const look=lookOf([empty,empty,half],'#f3efe6');
 assert.equal(look.still,0,"the first and last pictures differ: the group moved");
 assert.equal(lookOf([half,half],"#f3efe6",[[empty,empty],[empty,half]]).still,0.5,"one of two groups stays the same");
 assert.ok(look.ink>0.1&&look.ink<0.4);
 assert.equal(look.text,null,'pictures without an audit have no text measure');
});

test('hints name what is off, in plain words, and compare with the reference',()=>{
 const fine={ink:0.2,text:0.1,elements:6,colors:4,still:0.2};
 assert.deepEqual(hints(fine),[]);
 const off=hints({ink:0.03,text:0.3,elements:18,colors:11,still:0.5});
 assert.equal(off.length,5);
 assert.match(off.join('\n'),/画面偏空.*\n文字偏多.*\n元素偏多.*\n颜色偏杂.*\n画面经常不动/);
 assert.match(hints({...fine,ink:0.55})[0],/画面偏满/);
 const ref=hints({...fine,ink:0.45,colors:8,still:0.6},{ink:0.15,colors:3,still:0.1});
 assert.ok(ref.some(h=>/和参考相比画面更满/.test(h))&&ref.some(h=>/颜色比参考多/.test(h))&&ref.some(h=>/比参考更常停住/.test(h)));
});
