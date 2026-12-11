import colorsys
def lum(h):
    h=h.lstrip('#'); c=[int(h[i:i+2],16)/255 for i in (0,2,4)]
    c=[x/12.92 if x<=0.03928 else ((x+0.055)/1.055)**2.4 for x in c]
    return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2]
def cr(a,b):
    A,B=sorted([lum(a),lum(b)],reverse=True); return (A+0.05)/(B+0.05)
def hsl(h):
    h=h.lstrip('#'); r,g,b=[int(h[i:i+2],16)/255 for i in (0,2,4)]
    H,L,S=colorsys.rgb_to_hls(r,g,b); return f"{H*360:.1f} {S*100:.1f}% {L*100:.1f}%"
SHARED = {  # same in both modes
 "sidebar":"#111A1A","sidebar-foreground":"#EFE7D8","sidebar-muted":"#A7AFA6","sidebar-border":"#263332","sidebar-accent":"#FF8A3D","sidebar-active":"#3A2416",
 "brand-gold":"#F2B94B","brand-gold-deep":"#C9822A","brand-maroon":"#8E1B3A","brand-leaf":"#F7E3B5","brand-leaf-deep":"#D9A85B",
 "led-red":"#FF6A3D","led-green":"#7CF0A8","lcd":"#070B0B","paper":"#F2ECDF","paper-foreground":"#2A2620","paper-muted":"#6B6356",
}
DARK = {
 "background":"#0D1515","foreground":"#EFE7D8","surface":"#152020","surface-raised":"#1B2828","muted":"#1B2828","muted-foreground":"#A7AFA6",
 "border":"#263332","input":"#5E6E6B","ring":"#FFB27A","primary":"#EFE7D8","primary-foreground":"#0D1515",
 "accent":"#FF8A3D","accent-foreground":"#1A0F06","accent-ledge":"#9A4E22","accent-text":"#FFB27A",
 "success":"#5CCB8F","warning":"#F2C14E","danger":"#FF6B5B","danger-foreground":"#1A0F06","brand-text":"#F2B94B",
 "age-0":"#5E6E6B","age-1":"#B9874F","age-2":"#E0782E","age-3":"#FF8A3D",
}
LIGHT = {
 "background":"#DCE3E0","foreground":"#142020","surface":"#F7F9F8","surface-raised":"#FFFFFF","muted":"#EDF1EF","muted-foreground":"#4E5B58",
 "border":"#CBD5D2","input":"#7A8885","ring":"#B4501A","primary":"#142020","primary-foreground":"#F7F9F8",
 "accent":"#B4501A","accent-foreground":"#FFFFFF","accent-ledge":"#6E2E0C","accent-text":"#A8430F",
 "success":"#1E7A4C","warning":"#8A5A00","danger":"#B8231A","danger-foreground":"#FFFFFF","brand-text":"#8A5512",
 "age-0":"#9AA6A3","age-1":"#C99A5B","age-2":"#D9692A","age-3":"#A8430F",
}
CHECKS = [  # (fg, bg, minimum, why)
 ("foreground","background",4.5,"body text on page"),("foreground","surface",4.5,"body text on cards"),("foreground","surface-raised",4.5,"text on raised"),
 ("muted-foreground","surface",4.5,"secondary text on cards"),("muted-foreground","background",4.5,"secondary text on page"),("muted-foreground","muted",4.5,"secondary text on muted"),
 ("accent-foreground","accent",4.5,"primary button label"),("accent-text","surface",4.5,"links and accent text"),("primary-foreground","primary",4.5,"inverted chips"),
 ("success","surface",4.5,"success text"),("warning","surface",4.5,"warning text"),("danger","surface",4.5,"danger text"),("danger-foreground","danger",4.5,"danger button label"),
 ("brand-text","surface",4.5,"Kannada and tagline on cards"),
 ("input","surface",3.0,"field borders (UI)"),("ring","surface",3.0,"focus ring (UI)"),("ring","background",3.0,"focus ring on page (UI)"),("accent","surface",3.0,"filled button edge (UI)"),
]
SHARED_CHECKS = [("sidebar-foreground","sidebar",4.5,"sidebar text"),("sidebar-muted","sidebar",4.5,"sidebar secondary"),("sidebar-foreground","sidebar-active",4.5,"active nav item"),
 ("brand-gold","sidebar",4.5,"wordmark script on sidebar"),("led-red","lcd",4.5,"controller display"),("led-green","lcd",4.5,"controller display"),
 ("paper-foreground","paper",4.5,"day slip text"),("paper-muted","paper",4.5,"day slip secondary")]
if __name__ == "__main__":
    bad=0
    for name,P in (("dark",{**SHARED,**DARK}),("light",{**SHARED,**LIGHT})):
        for f,b,mn,why in CHECKS+SHARED_CHECKS:
            v=cr(P[f],P[b]); ok=v>=mn; bad+= not ok
            if not ok or name=="dark" and False: pass
            print(f"{name:5} {'PASS' if ok else 'FAIL'} {v:5.2f} (min {mn}) {f} on {b}  [{why}]")
    print("failures:",bad)
