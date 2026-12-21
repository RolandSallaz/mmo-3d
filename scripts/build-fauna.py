"""blender -b --factory-startup -P scripts/build-fauna.py
Author in XY, nose +Y. Two shape keys per creature: locomotion and attack.
"""
import bpy
from math import sin, cos, pi, tau
from mathutils import Vector as V
from pathlib import Path

out = Path(__file__).resolve().parents[1] / 'assets/fauna'
out.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
material = bpy.data.materials.new('Chitin')
material.use_backface_culling = True
tree = material.node_tree
surface = tree.nodes.get("Principled BSDF")
surface.inputs["Metallic"].default_value = .28
surface.inputs["Roughness"].default_value = .46
paint = tree.nodes.new('ShaderNodeVertexColor')
paint.layer_name = 'Color'
tree.links.new(paint.outputs['Color'],surface.inputs['Base Color'])

def rgb(hexcode):
    return V(tuple((c/255)**2.2 for c in bytes.fromhex(hexcode)))

def vertex(p, color, weight):
    x,y,z=p
    s=1 if x>0 else -1
    u=abs(x)
    w=weight
    idle=V((0,0,.023*sin(y*5)))
    if species=='vespid':
        idle=V((-.036*x*w,-.08*u*w,.33*u*w))
    if species=='ignid':
        idle=V((.18*w*max(0,-y),0,.11*w+.05*z))
    if species=='phantom':
        idle=V((-.1*x*w,.04*w,.26*u*u*w+.084*w*sin(7*y)))
    if species=='ferrite':
        idle=V((-.062*x*w,.051*s*w,.039*w))
    if species=='devourer':
        idle=V((-y*.24*w,x*.24*w,.16*sin(7*x+5*y)*w))
    if species=='devourer':
        flare=V((.12*x,.12*y,.13*(1-min(1,u*u+y*y))))
    else:
        flare=V((.16*x*w,.08*max(0,y),.05*z+.07*max(0,y)))
    vertices.append(p)
    colors.append((*color,1))
    moves.append(idle)
    attacks.append(flare)

# Sweep elliptical sections along the carapace, limbs and tendrils.
def tube(points, color, n=7, flat=1, motion=0, axis=(0,0,1), ridge=.22):
    base=len(vertices)
    path=[V(p[:3]) for p in points]
    previous=None
    for j,(p,spec) in enumerate(zip(path,points)):
        tangent=(path[min(j+1,len(path)-1)]-path[max(j-1,0)]).normalized()
        across=V(axis).cross(tangent)
        if across.length<.02: across=V((0,1,0)).cross(tangent)
        across.normalize()
        if previous is not None and previous.dot(across)<0: across.negate()
        previous=across
        up=tangent.cross(across)
        r=max(.002,spec[3])
        tint=rgb(spec[4] if len(spec)>4 else color)
        for i in range(n):
            a=tau*i/n
            shade=1-ridge*(1-sin(a))*.75
            vertex(p+r*(cos(a)*across+sin(a)*up*flat),tint*shade,motion*j/(len(path)-1))
            if j:
                k=base+(j-1)*n+i
                l=base+(j-1)*n+(i+1)%n
                faces.append((k,l,l+n,k+n))
    faces.append(tuple(reversed(range(base,base+n))))
    faces.append(tuple(range(len(vertices)-n,len(vertices))))

def gem(x,y,z,r,color,elong=1,flat=.8,n=8):
    tube([(x,y+r*elong*t,z,r*f) for t,f in [(-1,.12),(-.62,.77),(0,1),(.62,.77),(1,.12)]],color,n,flat)

def horn(a,b,c,r,color,tip,n=6,flat=1,motion=1):
    points = []
    for t in (0, .25, .5, .75, 1):
        p = V(a)*(1-t)**2 + V(b)*2*t*(1-t) + V(c)*t*t
        points.append((*p, r*(1-t*t), tip if t==1 else color))
    tube(points,color,n,flat,motion)

def blade(side,sections,color,edge,motion=1):
    # Wide, ridged, swept fin with a contrast strip along the leading edge.
    base=len(vertices)
    for j,(x,y,z,r) in enumerate(sections):
        for k,(dy,dz,c,shade) in enumerate([(1,0,edge,1),(.74,.042,color,1),(-.14,.065,color,.74),(-1,0,edge,.54),(-.2,-.05,color,.5)]):
            vertex(V((side*x,y+dy*r,z+dz*min(1,r*9))),rgb(c)*shade,motion*j/(len(sections)-1))
            if j:
                a=base+(j-1)*5+k
                b=base+(j-1)*5+(k+1)%5
                face=(a,b,b+5,a+5)
                faces.append(face if side>0 else face[::-1])
    for j in [0,len(sections)-1]:
        cap=tuple(range(base+j*5,base+j*5+5))
        faces.append(cap if (j==0)==(side>0) else cap[::-1])

# Armoured mantle, with a narrower iridescent edge and a recessed luminous seam.
def scale(x,y,z,w,l,h,base,lip,n=10):
    tube([(x,y+l*t,z+h*dz,w*r,col) for t,dz,r,col in [
        (-1,-.08,.025,lip),(-.62,.09,.55,base),(-.15,.16,.94,base),
        (.3,.08,1,base),(.64,-.08,.72,lip),(.75,-.1,.44,base)]],base,n,h/w)

def vespid(b):
    shell,edge,vein,amber='212134','695141','ffb443','a86327'
    tube([(0,y,z,r,c) for y,z,r,c in [
        (-1.19,.14,0,vein),(-.91,.03,.045,edge),(-.74,.01,.135,shell),(-.54,0,.195,amber),
        (-.38,0,.146,shell),(-.23,0,.13,edge),(.035,0,.27,shell),(.32,.02,.24,shell),
        (.55,.02,.155,edge),(.75,0,0,shell)]],shell,12,.79)
    for j in range(4):
        scale(0,-.315-j*.129,.068,.163-.019*j,.199,.09-j*.009,shell,amber,8)
    scale(0,.095,.116,.256,.41,.125,shell,edge,12)
    scale(0,.397,.114,.184,.31,.09,shell,edge,10)
    for s in [-1,1]:
        # Glassy flight vanes swept back from a reinforced shoulder.
        blade(s,[(.11,.17,.072,.024),(.285,.178,.124,.098),(.49,.122,.164,.189),
                 (.714,.005,.19,.184),(.94,-.14,.205,.119),(1.105,-.34,.261,.004)],'945829',vein)
        blade(s,[(.105,.035,.04,.032),(.34,-.116,.075,.109),(.54,-.295,.133,.142),
                 (.66,-.51,.184,.08),(.65,-.76,.26,.003)],'6c402c','d18c3f')
        tube([(s*.106,.207,.147,.07),(s*.274,.244,.175,.085),(s*.522,.228,.209,.064,edge),
              (s*.779,.093,.24,.033),(s*1.07,-.24,.26,0,vein)],shell,7,.74,1)
        tube([(s*.068,.49,.174,.009),(s*.127,.435,.189,.022),(s*.165,.342,.17,.004)],vein,6)
        tube([(s*.133,.337,.081,.083),(s*.22,.51,.077,.078),(s*.222,.657,.065,.039,edge),
              (s*.163,.795,.05,0,amber)],shell,8,.73)
        for j in range(3):
            y=.153-.147*j
            tube([(s*.13,y,0,.046),(s*(.35+.047*j),y-.058,-.07,.056,edge),
                  (s*(.43+.027*j),y-.238,-.08,.025),(s*.327,y-.427,-.046,0,amber)],shell,5)
        if b:
            blade(s,[(.12,.254,.031,.082),(.355,.412,.127,.162),(.579,.51,.26,.144),
                     (.79,.51,.35,.069),(.933,.471,.44,0)],'a8521b',vein)
            tube([(s*.165,.14,.152,.123),(s*.296,.36,.203,.108),(s*.374,.632,.28,.07,edge),
                  (s*.338,.824,.34,.035),(s*.189,1.016,.399,0,vein)],shell,9,.87)
            for j in range(3):
                y=-.22-.16*j
                tube([(s*.101,y,.04,.083),(s*.24,y-.101,.12,.087,edge),(s*.281,y-.26,.164,.033),
                      (s*.246,y-.383,.145,0,vein)],shell,6)
    gem(0,.071,.243,.051,vein,2.8,.62)

def ignid(b):
    shell,rock,fire,hot='271f2b','63312e','ff5815','ffb640'
    tube([(0,.762,.01,.003),(0,.54,.03,.193),(0,.15,.01,.348),(0,-.253,0,.285),
          (.086,-.51,.01,.159),(.245,-.75,.073,.117),(.248,-.98,.13,.057),(.093,-1.184,.21,0,hot)],rock,11,.82,.88)
    for i in range(5):
        y=.467-i*.241
        r=[.224,.326,.362,.319,.195][i]
        x=.085 if i==4 else 0
        scale(x,y,.128,r,.294,.147,shell,rock,10)
        tube([(x,y-.18,.207,.009),(x,y,.299,.032),(x,y+.113,.246,.006)],hot,5,.55)
        for s in [-1,1]:
            tube([(x+s*.041,y+.078,.275,.006),(x+s*r*.46,y+.046,.272,.028),
                  (x+s*r*.79,y-.032,.22,.018,fire),(x+s*r*.96,y-.09,.134,0)],fire,5,.75)
    for s in [-1,1]:
        tube([(s*.121,.394,.087,.135),(s*.229,.478,.099,.124),(s*.311,.631,.141,.074),
              (s*.302,.836,.216,0,fire)],shell,8)
        for j in range(4):
            y=.431-j*.257
            reach=[.61,.812,.75,.533][j]
            tube([(s*.196,y,.04,.105),(s*.35,y+.043,.079,.171,rock),
                  (s*reach*.734,y-.075,.132,.122),(s*reach*.92,y-.235,.147,.063),
                  (s*reach,y-.405,.13,.001,fire)],shell,7,.79,.38)
            tube([(s*.271,y+.053,.19,.008),(s*.382,y+.036,.212,.019,hot),
                  (s*reach*.77,y-.114,.227,.002)],fire,5)
        if b:
            for j in range(4):
                y=.414-.189*j
                dx=.833+.204*sin(j*1.01)
                tube([(s*.164,y,.091,.103),(s*.369,y+.19,.176,.142),
                      (s*dx*.668,y+.26-.089*j,.23,.112,rock),
                      (s*dx*.867,y+.327-.14*j,.33,.064),(s*dx,y+.448-.236*j,.476,.003,fire)],shell,7,.93)
            horn((s*.116,.158,.206),(s*.228,.305,.398),(s*.322,.57,.606),.093,rock,fire,7)
    gem(0,.25,.311,.094,fire,1.47,.46)

def phantom(b):
    dark,skin,iris,ice='17182f','413264','9b62f7','8edffc'
    tube([(0,-.86,.07,0),(0,-.376,0,.106),(0,.07,.02,.255),(0,.362,.098,.226),(0,.53,.112,.065)],dark,12,.61)
    for s in [-1,1]:
        blade(s,[(.04,.091,0,.38),(.229,.038,.081,.468),(.407,.026,.072,.431),
                 (.584,.086,.049,.297),(.752,.122,.026,.207),(.968,.272,.072,.139),
                 (1.079,.491,.199,.059),(1.088,.672,.286,.002)],skin,ice)
        blade(s,[(.093,-.063,.081,.156),(.269,-.198,.14,.242),(.431,-.347,.171,.16),
                 (.542,-.546,.176,.071),(.486,-.818,.253,.002)],'302153',iris)
        tube([(s*.074,.374,.128,.075),(s*.255,.424,.151,.071),(s*.445,.373,.141,.047),
              (s*.74,.302,.091,.03),(s*.962,.39,.115,.009,iris)],dark,7,.7,1)
        for i in range(4):
            u=.331+.133*i
            tube([(s*.126,.202,.15,.022),(s*u*.777,.216,.195,.019,iris),
                  (s*u,.037+i*.043,.17-.021*i,.01),(s*(u+.074),-.19+i*.087,.14,0,ice)],skin,5,.69,1)
        for j in range(4 if b else 2):
            x=.058+j*.098
            tube([(s*(x+.071*sin(k*.76+j)),.02-k*(.151-.019*j),.021+.092*sin(.64*k+j),.044*(1-k/8.24),ice if k==8 else iris if k>5 else skin) for k in range(9)],iris,5,.72,1.4)
        if b:
            blade(s,[(.086,.203,.072,.117),(.284,.379,.151,.249),(.504,.534,.198,.168),
                     (.683,.73,.263,.076),(.719,.99,.349,0)],skin,iris)
            blade(s,[(.109,-.037,.133,.062),(.457,-.151,.214,.17),(.727,-.342,.257,.126),
                     (.947,-.653,.316,0)],skin,ice)
    scale(0,.04,.127,.194,.52,.106,dark,'534287',12)
    gem(0,.137,.238,.051,ice,2.88,.62)
    if b:
        for s in [-1,1]:
            tube([(s*.032,.07,.191,.067),(s*.155,.339,.244,.062),(s*.21,.551,.374,.037,iris),
                  (s*.174,.751,.477,0,ice)],dark,7)

def ferrite(b):
    dark,ore,steel,edge='131d2c','824027','3a485a','ff8e43'
    gem(0,-.05,0,.48,dark,1,.61,12)
    for i in range(3):
        y=.182-i*.215
        scale(0,y,.166,[.393,.491,.36][i],.315,.141,steel,'627082',10)
    for s in [-1,1]:
        for i in range(4):
            y=.117-.145*i
            k=.626-.055*i
            tube([(s*.24,y,.054,.11),(s*k,y-.063,.06,.118),
                  (s*(k+.195),y-.219,-.012,.079),(s*(k+.209),y-.358,-.078,.035,ore),
                  (s*(k+.083),y-.575,-.151,0)],steel,6,.83,.86)
        tube([(s*.27,.004,.018,.131),(s*.61,.041,.048,.149),(s*.811,.234,.086,.128,ore),
              (s*.839,.411,.109,.142),(s*.698,.55,.138,.109)],dark,8,.86,.21)
        tube([(s*.767,.276,.093,.101),(s*.799,.446,.139,.21),(s*.733,.601,.177,.201,steel),
              (s*.6,.768,.208,.127),(s*.408,.853,.225,.068,ore),(s*.283,.858,.187,0,edge)],dark,10,.71,.4)
        tube([(s*.71,.361,.111,.114),(s*.539,.46,.135,.115,steel),(s*.448,.596,.181,.057,ore),
              (s*.424,.739,.192,0,edge)],dark,8,.73,.7)
        tube([(s*.874,.433,.252,.009),(s*.78,.572,.312,.027),(s*.543,.797,.275,.003)],edge,6)
        for j in range(3):
            y=.233-j*.21
            tube([(s*.076,y,.311,.003),(s*.172,y-.06,.302,.022),(s*.355,y-.16,.22,.003)],edge,6,.66)
            horn((s*.116,y,.235),(s*.32,y-.046,.227),(s*.507,y-.269,.146),.109,steel,ore,7,.51)
        if b:
            for j in range(3):
                x=.132+.121*j
                tube([(s*x,-.079,.117,.102),(s*(x+.037),-.235,.229,.143,steel),
                      (s*(x+.121),-.479,.272,.092),(s*(x+.219),-.803+.096*j,.353,0,ore)],dark,7,.85)
                horn((s*.838,.33+j*.118,.16),(s*.965,.419+j*.102,.2),(s*1.048,.583+j*.113,.24),.082,steel,ore,6)
            scale(s*.149,.018,.275,.138,.359,.101,steel,ore)
    gem(0,.114,.319,.059,edge,2.18,.53)
    for s in [-1,1]:
        for j in range(3):
            x=.066+.06*j
            tube([(s*x,.306,.19,.028),(s*(x+.022),.448,.11,.034),
                  (s*x,.525,.063,0,edge)],ore,6)
        tube([(s*.028,.249,.307,.008),(s*.128,.324,.25,.033),(s*.252,.34,.156,0)],edge,6,.51)

def devourer(b):
    dark,skin,eye,bone='0b1321','233847','50ffc0','95bdb2'
    def radial(a,r,z,w):
        return (r*cos(a),r*sin(a),z,w)
    def ring(r,z,w,c,n):
        tube([radial(i*tau/n,r,z,w) for i in range(n+1)],c,6)
    gem(0,0,-.121,.481,dark,1,.46,12)
    ring(.409,.113,.136,dark,20)
    ring(.327,.189,.026,eye,20)
    count=8 if b else 7
    for i in range(count):
        a=tau*i/count
        length=.89+.11*sin(i*5.61)
        def coil(j):
            return a+.094*j+.235*sin(j*.554+i*.26)
        tube([radial(coil(j),(.365+.088*j)*length,.051+.105*sin(j*.66+i*.48),.178*(1-j/10)**1.08)
              for j in range(11)],skin,6,.77,1)
        tube([radial(coil(j)+.022,(.365+.088*j)*length,.051+.105*sin(j*.66+i*.48)+.134*(1-j/10),.019*(1-j/10))
              for j in range(11)],eye,4,1,1)
        if b:
            tube([radial(a,.41,.134,.152),radial(a-.146,.615,.206,.152),
                  radial(a-.319,.72,.278,.107),radial(a-.491,.77,.351,.058),radial(a-.643,.78,.427,.003)+(bone,)],'293142',6)
    for j in range(2 if b else 1):
        n=15 if j==0 else 10
        for i in range(n):
            a=tau*(i+j*.5)/n
            r=.375-j*.129
            tube([radial(a,r,.198-j*.127,.049),radial(a+.077,r-.051,.286-j*.142,.03),
                  radial(a+.241,r-.136,.212-j*.18,.002)],bone,5)
    ring(.125,.07,.015,eye,14)
    if b: ring(.533,.056,.032,eye,16)

for index,build in enumerate([vespid,ignid,phantom,ferrite,devourer]):
    species=build.__name__
    bpy.ops.object.select_all(action='DESELECT')
    for boss in [False,True]:
        vertices,colors,faces,moves,attacks=[],[],[],[],[]
        build(boss)
        name=species+('Boss' if boss else '')
        mesh=bpy.data.meshes.new(name)
        mesh.from_pydata(vertices,[],faces)
        mesh.update()
        for poly in mesh.polygons: poly.use_smooth=True

        obj=bpy.data.objects.new(name,mesh)
        bpy.context.collection.objects.link(obj)
        obj.select_set(True)
        bpy.context.view_layer.objects.active=obj
        obj.data.materials.append(material)
        attr=mesh.color_attributes.new(name="Color",type="BYTE_COLOR",domain="POINT")
        for item,color in zip(attr.data,colors): item.color=color
        obj.shape_key_add(name='Basis')
        for label,delta in [('Swim',moves),('Strike',attacks)]:
            key=obj.shape_key_add(name=label)
            key.slider_min=-1
            key.value=0
            for i,d in enumerate(delta): key.data[i].co=vertices[i]+d
        mesh.calc_loop_triangles()
        assert len(mesh.loop_triangles) <= 4000, name
        print(name,len(mesh.loop_triangles),'triangles')
    bpy.ops.export_scene.gltf(filepath=str(out/(species+'.glb')),export_format='GLB',use_selection=True,
        export_meshopt_compression_enable=True,export_animations=False,export_morph=True,export_morph_normal=True,export_yup=True)
    for ob in bpy.context.selected_objects: ob.location=(index*3,3*int(ob.name.endswith('Boss')),0)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(out/'fauna.blend'),compress=True)
