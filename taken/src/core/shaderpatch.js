// Global shader chunk edits. Import before any material compiles.
import * as THREE from 'three';
const C = THREE.ShaderChunk;
// Inside a probe grid the baked probes supply diffuse ambient, so the captured environment only adds reflections.
C.lights_fragment_maps = C.lights_fragment_maps.replace('irradiance += getIBLIrradiance( geometryNormal );',
  `#if NUM_LIGHT_PROBE_GRIDS > 0
     if ( probeGrid < 0 ) irradiance += getIBLIrradiance( geometryNormal );
   #else
     irradiance += getIBLIrradiance( geometryNormal );
   #endif`);
// Skin: per-channel wrapped diffuse imitates light bleeding through flesh at the terminator. Specular keeps the true N.L.
C.lights_physical_pars_fragment = C.lights_physical_pars_fragment.replace(
  'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );\n\tvec3 irradiance = dotNL * directLight.color;',
  `float rawNL = dot( geometryNormal, directLight.direction );
	float dotNL = saturate( rawNL );
	vec3 irradiance = dotNL * directLight.color;
	#ifdef SKIN_SSS
		vec3 wrapW = vec3( 0.34, 0.13, 0.07 );
		vec3 wrapD = saturate( ( vec3( rawNL ) + wrapW ) / ( ( 1.0 + wrapW ) * ( 1.0 + wrapW ) ) ) * directLight.color;
	#else
		vec3 wrapD = irradiance;
	#endif`);
C.lights_physical_pars_fragment = C.lights_physical_pars_fragment.replace('reflectedLight.directDiffuse += irradiance * diffuseBRDF', 'reflectedLight.directDiffuse += wrapD * diffuseBRDF');
if (!C.lights_physical_pars_fragment.includes('+= wrapD *')) console.warn('skin patch did not apply');
// Keep grazing-angle highlights finite so bloom never picks up single hot pixels.
C.lights_fragment_end += '\nreflectedLight.directSpecular = min( reflectedLight.directSpecular, vec3( 6.0 ) );';
