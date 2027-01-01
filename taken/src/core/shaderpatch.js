// Global shader chunk edits. Import before any material compiles.
import * as THREE from 'three';
const C = THREE.ShaderChunk;
// Indoor light comes from per-room irradiance probes (see world/gi.js), packed into one 3D texture with a small header:
//   slice 0, row k = room k: [min.xyz, zOffset] [size.xyz, -] [probeCount.xyz, -]; texel (3,0,0).x = number of rooms.
// Uniform reuse: probesMin/Max = bounds of the room the reflection capture was taken in, probesResolution = capture point.
C.lightprobes_pars_fragment = `#if NUM_LIGHT_PROBE_GRIDS > 0
uniform highp sampler3D probesSH[ NUM_LIGHT_PROBE_GRIDS ];
uniform vec3 probesMin[ NUM_LIGHT_PROBE_GRIDS ];
uniform vec3 probesMax[ NUM_LIGHT_PROBE_GRIDS ];
uniform vec3 probesResolution[ NUM_LIGHT_PROBE_GRIDS ];
uniform float probesIntensity[ NUM_LIGHT_PROBE_GRIDS ];
bool roomIrradiance( vec3 p, vec3 n, out vec3 result ) {
	int rooms = int( texelFetch( probesSH[ 0 ], ivec3( 3, 0, 0 ), 0 ).x + .5 ); result = vec3( 0. );
	vec3 q = p + n * .12; vec4 h0, h1; int hit = - 1;
	for ( int k = 0; k < 16; k ++ ) { if ( k >= rooms ) break;
		h0 = texelFetch( probesSH[ 0 ], ivec3( 0, k, 0 ), 0 ); h1 = texelFetch( probesSH[ 0 ], ivec3( 1, k, 0 ), 0 );
		if ( all( greaterThan( q, h0.xyz - .06 ) ) && all( lessThan( q, h0.xyz + h1.xyz + .06 ) ) ) { hit = k; break; } }
	if ( hit < 0 ) return false;
	vec3 res = texelFetch( probesSH[ 0 ], ivec3( 2, hit, 0 ), 0 ).xyz, dim = vec3( textureSize( probesSH[ 0 ], 0 ) ), sp = h1.xyz / res;
	vec3 g = clamp( ( p + n * sp * .4 - h0.xyz ) / h1.xyz * res, vec3( .5 ), res - .5 ); vec2 uv = g.xy / dim.xy; float z = h0.w + g.z;
	#define PSH( i ) textureLod( probesSH[ 0 ], vec3( uv, ( z + float( i ) * res.z ) / dim.z ), 0. )
	vec4 s0 = PSH( 0 ), s1 = PSH( 1 ), s2 = PSH( 2 ), s3 = PSH( 3 ), s4 = PSH( 4 ), s5 = PSH( 5 ), s6 = PSH( 6 );
	result = s0.xyz * .886227 + vec3( s0.w, s1.xy ) * 1.023328 * n.y + vec3( s1.zw, s2.x ) * 1.023328 * n.z + s2.yzw * 1.023328 * n.x
		+ s3.xyz * .858086 * n.x * n.y + vec3( s3.w, s4.xy ) * .858086 * n.y * n.z + vec3( s4.zw, s5.x ) * ( .743125 * n.z * n.z - .247708 )
		+ s5.yzw * .858086 * n.x * n.z + s6.xyz * .429043 * ( n.x * n.x - n.y * n.y );
	result = max( result, s0.xyz * .886227 * .12 ); return true;
}
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
vec3 roomRadiance( vec3 viewDir, vec3 normal, float roughness, vec3 p ) {
	vec3 r = reflect( - viewDir, normal ); r = normalize( mix( r, normal, pow4( roughness ) ) ); r = transformDirectionByInverseViewMatrix( r, viewMatrix );
	vec3 a = probesMin[ 0 ], b = probesMax[ 0 ];
	if ( b.x > a.x && all( greaterThan( p, a - .3 ) ) && all( lessThan( p, b + .3 ) ) ) {
		vec3 inv = 1. / ( r + sign( r ) * 1e-5 + step( abs( r ), vec3( 0. ) ) * 1e-5 ), t1 = ( b - p ) * inv, t0 = ( a - p ) * inv, tm = max( t0, t1 ); float d = max( min( min( tm.x, tm.y ), tm.z ), 0. );
		r = normalize( mix( p + r * d - probesResolution[ 0 ], r, .0 ) ); }
	return textureLod( envMap, envMapRotation * r, roughnessToMip( roughness ) ).rgb * envMapIntensity * probesIntensity[ 0 ];
}
#endif
#endif`;
C.lights_fragment_begin = C.lights_fragment_begin.replace(/#if NUM_LIGHT_PROBE_GRIDS > 0[\s\S]*?\n\t#endif\n/, `#if NUM_LIGHT_PROBE_GRIDS > 0
		vec3 probeWorldPos = ( ( vec4( geometryPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz;
		vec3 probeWorldNormal = transformNormalByInverseViewMatrix( geometryNormal, viewMatrix ), roomIrr;
		bool inRoom = roomIrradiance( probeWorldPos, probeWorldNormal, roomIrr );
		if ( inRoom ) irradiance += roomIrr * probesIntensity[ 0 ];
	#endif
`);
C.lights_fragment_maps = C.lights_fragment_maps.replace('irradiance += getIBLIrradiance( geometryNormal );',
  `#if NUM_LIGHT_PROBE_GRIDS > 0
     if ( ! inRoom ) irradiance += getIBLIrradiance( geometryNormal ) * probesIntensity[ 0 ];
   #else
     irradiance += getIBLIrradiance( geometryNormal );
   #endif`).replace('#else\n\t\tvec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );', `#elif NUM_LIGHT_PROBE_GRIDS > 0
		vec3 iblRadiance = roomRadiance( geometryViewDir, geometryNormal, material.roughness, probeWorldPos );
	#else
		vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );`);
if (!C.lights_fragment_begin.includes('inRoom') || !C.lights_fragment_maps.includes('roomRadiance')) console.warn('probe patch did not apply');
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
