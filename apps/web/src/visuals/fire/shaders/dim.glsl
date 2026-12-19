uniform float dim;
vec3 nightLight(vec3 rgb) {
    if (dim == 0.) return rgb;
    rgb=clamp(rgb,0.,1.);
    vec3 linear=mix(pow((rgb+.055)/1.055,vec3(2.4)),rgb/12.92,lessThanEqual(rgb,vec3(.04045)));
    linear*=mix(1.,.135,dim);
    return mix(1.055*pow(linear,vec3(1./2.4))-.055,12.92*linear,lessThanEqual(linear,vec3(.0031308)));
}
