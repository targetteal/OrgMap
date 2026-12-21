import {test} from "node:test";
import assert from "node:assert/strict";
import {DEFAULT_MAP_STYLE} from "../../packages/contracts/map-style.js";
import {defaults,settings} from "../../server/modules/administration/domain.js";
import {mapStyleReleased,mapStyleSetting} from "../../server/modules/administration/map-style.js";
test('organization settings store a normalized circles map style',()=>{
 const base=defaults('Pagoana');
 const saved=settings({...base,display:{...base.display,map:{style:{fill:'alternate',border:'<script>',borderWeight:40},allowPersonal:false}}});
 assert.deepEqual(saved.display.map,{style:{...DEFAULT_MAP_STYLE,fill:'alternate',borderWeight:2.5},allowPersonal:false});
 assert.throws(()=>settings({...base,display:{...base.display,theme:{}}}),/INVALID_REQUEST/);
 assert.equal(settings(base).display.map,undefined);
});
test('older clients that omit the map style keep the saved one',()=>{
 const previous={style:{...DEFAULT_MAP_STYLE,texture:'dots'},allowPersonal:true};
 assert.deepEqual(mapStyleSetting(undefined,previous),previous);
 assert.equal(mapStyleSetting(undefined,undefined),undefined);
 assert.equal(mapStyleSetting({style:{texture:'grain'}},previous)?.style.texture,'grain');
});
test('the map style editor is released per organization',()=>{
 assert.equal(mapStyleReleased('org-a',undefined),false);
 assert.equal(mapStyleReleased('org-a',''),false);
 assert.equal(mapStyleReleased('org-a','org-b, org-a'),true);
 assert.equal(mapStyleReleased('org-c','org-b,org-a'),false);
 assert.equal(mapStyleReleased('org-c','*'),true);
});
