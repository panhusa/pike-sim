import * as THREE from "three";

const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
const from = chunk.indexOf("vec2 texelSize = vec2( 1.0 ) / shadowMapSize;"), until = chunk.indexOf(") * 0.2;", from) + ") * 0.2;".length;

/**
 * three.js softens a shadow with five samples turned by a pattern of dots on the screen, which shows as a grid wherever
 * a soft edge fills the picture (under water it often does). This weighs nine samples into an even ramp instead, five
 * texels wide (the 5x5 tent from I. Castaño's "Shadow Mapping Summary"). Replaces #include <shadowmap_pars_fragment>.
 */
export const smoothShadowPars =
  from < 0
    ? chunk
    : `${chunk.slice(0, from)}
				vec2 shAt = shadowCoord.xy * shadowMapSize, shBase = floor( shAt + 0.5 ), st = shAt + 0.5 - shBase;
				shBase = ( shBase - 0.5 ) / shadowMapSize;
				vec3 uw = vec3( 4.0 - 3.0 * st.x, 7.0, 1.0 + 3.0 * st.x ), vw = vec3( 4.0 - 3.0 * st.y, 7.0, 1.0 + 3.0 * st.y );
				vec3 us = vec3( ( 3.0 - 2.0 * st.x ) / uw.x - 2.0, ( 3.0 + st.x ) / 7.0, st.x / uw.z + 2.0 ) / shadowMapSize.x;
				vec3 vs = vec3( ( 3.0 - 2.0 * st.y ) / vw.x - 2.0, ( 3.0 + st.y ) / 7.0, st.y / vw.z + 2.0 ) / shadowMapSize.y;
				shadow = 0.0;
				for ( int j = 0; j < 3; j ++ ) for ( int i = 0; i < 3; i ++ )
					shadow += uw[ i ] * vw[ j ] * texture( shadowMap, vec3( shBase + vec2( us[ i ], vs[ j ] ), shadowCoord.z ) );
				shadow /= 144.0;
${chunk.slice(until)}`;
