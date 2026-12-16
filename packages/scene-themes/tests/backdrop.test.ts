import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ThemeBackdrop,backdropOver,fade,handoverStyle} from '../src/backdrop';
import type {ThemeBackground} from '../src/index';

const draw=(background:ThemeBackground,frame=0)=>renderToStaticMarkup(h(ThemeBackdrop,{background,rule:'#78c8ff4d',accent:'#4dd2ff',frame,id:'t'}));
const v1=(kind:ThemeBackground['kind']):ThemeBackground=>({kind,colors:[],intensity:1,drift:false});

test('v1 textures draw as they did before themes v2',()=>{
 assert.equal(draw(v1('solid')),'');
 assert.match(draw(v1('grid')),/opacity:0.5;background-image:linear-gradient\(#78c8ff4d 1px, transparent 1px\)/);
 assert.match(draw(v1('scanlines')),/height:1080px;.*opacity:0.35/);
 assert.match(draw(v1('grain')),/seed="7".*opacity="0.07"/);
 assert.equal(backdropOver(v1('scanlines')),true);
 assert.equal(backdropOver(v1('grid')),false);
});

test('v2 backgrounds use their colors and strength, and drift only when asked, frame by frame',()=>{
 const glow:ThemeBackground={kind:'glow',colors:['#ff2bd659','#22d3ee47'],intensity:0.5,drift:true};
 assert.match(draw(glow),/radial-gradient\(circle at 22.00% 33.00%, #ff2bd62d/);
 assert.notEqual(draw(glow,0),draw(glow,90),'drifts');
 assert.equal(draw(glow,90),draw(glow,90),'deterministic');
 assert.equal(draw({...glow,drift:false},0),draw({...glow,drift:false},90),'still without drift');
 assert.match(draw({kind:'gradient',colors:['#fdfbf7','#f6ecdc'],intensity:1,drift:false}),/linear-gradient\(135.00deg, #fdfbf7, #f6ecdc\)/);
 assert.match(draw({kind:'dots',colors:['#d8c8a8'],intensity:1,drift:false}),/radial-gradient\(#d8c8a8 1.6px/);
 assert.match(draw({kind:'paper',colors:[],intensity:0.8,drift:false}),/feTurbulence/);
 assert.equal(fade('#ff000080',0.5),'#ff000040');
});

test('a handover crossfades, slides, wipes or zooms the outgoing picture away',()=>{
 assert.deepEqual(handoverStyle('crossfade',0.25),{opacity:0.75});
 assert.equal(handoverStyle('slide',1).transform,'translateX(-1920.0px)');
 assert.equal(handoverStyle('wipe',0.5).clipPath,'inset(0 0 0 50.00%)');
 assert.equal(handoverStyle('zoom',1).opacity,0);
});
