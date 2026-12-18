// The shared glass pass supplies the cap coordinates, runners and wiped tracks.
#ifdef LITE
  // The pane is small even at full resolution. Keep the sparse large lenses on lite.
  pinned(field,pd,7.,24.6,chance*.5*unit*unit,wake,2.);
#endif
  float corner=pow(abs(uv.x*2.-1.),1.8)*pow(1.-uv.y,2.);
  float fog=glass*(.025+.34*corner)*(.5+.5*noise(p*9.))*(1.-wake);
  vec3 wet=textureLod(scene,uv+vec2(dx*wake*.28/aspect,0.),.25+blur*.45).rgb*4.;
  wet=mix(wet,textureLod(scene,uv,3.).rgb*4.+vec3(.045,.054,.064),fog);
  float channel=dx/max(width,.0001);
  wet+=trail*(exp(-abs(channel+.84)*6.)*.048-exp(-abs(channel-.75)*5.)*.032);
  wet*=1.-.065*track;
  float d=field.z, aa=clamp(fwidth(d)*.62,.018,.5);
  if(d<aa) {
    vec2 q=field.xy;
    float h=fract(field.w), r2=dot(q,q);
    float edge=smoothstep(-.40,-.035,d);
    vec2 image=uv-q*vec2(.24/aspect,.32)*(1.+.4*r2);
    vec3 outside=textureLod(scene,image,.6+1.4*h).rgb*4.;
    // Each water cap images the far hearth upside down, with increasing distortion at its edge.
    vec2 indoor=hearthOrigin+(uv-vec2(.28,.50))*hearthSpan*vec2(1.05,.78)-q*hearthSpan*(.64+.48*r2);
    vec2 blurStep=hearthSpan*.032;
    vec3 fire=(texture(flameMap,indoor).rgb*.4+
               texture(flameMap,indoor+blurStep).rgb*.3+
               texture(flameMap,indoor-blurStep).rgb*.3)*4.;
    vec3 wall=texture(roomMap,indoor).rgb*4.;
    float meniscus=1.-.79*edge;
    float aperture=smoothstep(.04,.32,fwidth(d));
    float interior=mix(.63,.08,aperture)*(.35+.65*h);
    vec3 lens=(outside*(.94-.36*interior)+wall*.22+fire*interior)*meniscus;
    float warm=exp(-dot((q-vec2(-.52,-.30))*vec2(4.,8.),(q-vec2(-.52,-.30))*vec2(4.,8.)));
    float cool=max(dot(q,normalize(vec2(.45,.89))),0.);
    lens+=vec3(.37,.14,.037)*warm*(.25+.75*h)
          +vec3(.085,.12,.17)*edge*cool*cool*(.4+strike);
    wet=mix(wet,lens,1.-smoothstep(-aa,aa,d));
  }
  color=vec4(max(wet,0.)*.25+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}
