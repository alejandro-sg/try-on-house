"""Generator of test/files/fixtures/, which are committed: run it again only when a kind of file is added. Everything is invented.
    python3 -m venv /tmp/v && /tmp/v/bin/pip install pillow numpy scipy reportlab pypdf python-docx openpyxl python-pptx ezdxf trimesh networkx pycollada lxml pillow_heif usd-core DracoPy
    /tmp/v/bin/python test/files/make.py      (also needs ffmpeg and node on the PATH, after npm ci)
"""
import sys, os, io, math, json, zipfile, gzip, random, subprocess, struct, email.message
out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures"); os.makedirs(out, exist_ok=True); P = lambda n: os.path.join(out, n)
from PIL import Image, ImageDraw, ImageFont
import numpy as np
random.seed(1); np.random.seed(1)
W, D, H = 40.0, 28.0, 9.0   # feet, the sample house
ROOMS = [("LIVING ROOM", 0, 0, 22, 16), ("KITCHEN", 22, 0, 18, 16), ("BEDROOM 1", 0, 16, 16, 12), ("BATH", 16, 16, 8, 12), ("BEDROOM 2", 24, 16, 16, 12)]
def plan_png(size=(1400, 1000), px=30, bg="white", ink="black"):
    im = Image.new("RGB", size, bg); d = ImageDraw.Draw(im)
    for n, x, y, w, h in ROOMS:
        d.rectangle([80 + x * px, size[1] - 80 - (y + h) * px, 80 + (x + w) * px, size[1] - 80 - y * px], outline=ink, width=8); d.text((100 + x * px, size[1] - 60 - (y + h) * px), f"{n} {w}' x {h}'", fill=ink, font_size=26)
    return im
def photo(w=1600, h=1200):
    y, x = np.mgrid[0:h, 0:w]; a = np.stack([120 + 90 * np.sin(x / 190) + y / 20, 100 + 60 * np.cos(y / 130) + x / 40, 90 + 70 * np.sin((x + y) / 240)], -1) + np.random.normal(0, 1.5, (h, w, 3)); return Image.fromarray(np.clip(a, 0, 255).astype("uint8"))
ph = photo(); plan = plan_png()
ex = Image.Exif(); ex[0x112] = 6; up = photo(2400, 1200); ImageDraw.Draw(up).rectangle([0, 0, 300, 1199], fill=(255, 0, 0)); up.save(P("turned.jpg"), exif=ex, quality=88)   # red strip must come out on top
plan.save(P("floor plan.png")); ph.save(P("room.webp")); ph.save(P("room.jpg")); plan.convert("P").save(P("plan.gif")); ph.resize((320, 240)).save(P("room.bmp")); plan.save(P("scan.tif"), compression="group4") if False else plan.convert("1").save(P("scan.tif"), compression="group4")
ph.resize((800, 600)).save(P("room.avif")); plan_png((4800, 3400), 110).save(P("big plan.png"))
import pillow_heif; pillow_heif.from_pillow(ph.resize((640, 480))).save(P("phone.heic"))
open(P("plan.svg"), "w").write('<svg xmlns="http://www.w3.org/2000/svg" width="11in" height="8.5in" viewBox="0 0 1100 850">' + "".join(f'<rect x="{50+x*25}" y="{800-(y+h)*25}" width="{w*25}" height="{h*25}" fill="none" stroke="#000" stroke-width="4"/><text x="{70+x*25}" y="{840-(y+h)*25}" font-size="18">{n}</text>' for n, x, y, w, h in ROOMS) + '<text x="50" y="835" font-size="14">FLOOR PLAN 1/4" = 1\'-0"</text></svg>')
open(P("bad.jpg"), "wb").write(open(P("room.jpg"), "rb").read()[:300]); open(P("empty.pdf"), "wb").close(); open(P("bad.pdf"), "wb").write(b"%PDF-1.7\nnot really"); open(P("bad.zip"), "wb").write(b"PK\x03\x04" + b"\0" * 300)
# PDF
from reportlab.pdfgen import canvas; from reportlab.lib.utils import ImageReader
def sheet(c, k=18.0, ox=100, oy=100, title="FIRST FLOOR PLAN", note='SCALE: 1/4" = 1\'-0"'):
    c.setLineWidth(3)
    for n, x, y, w, h in ROOMS: c.rect(ox + x * k, oy + y * k, w * k, h * k); c.setFont("Helvetica", 9); c.drawString(ox + x * k + 10, oy + (y + h) * k - 20, n); c.drawString(ox + x * k + 10, oy + (y + h) * k - 32, f"{w}'-0\" x {h}'-0\"")
    c.setLineWidth(.4); [c.line(ox + i * 9, oy - 30, ox + i * 9 + 4, oy - 26) for i in range(80)]
    c.setFont("Helvetica-Bold", 14); c.drawString(ox, oy - 50, title); c.drawString(ox, oy - 68, note)
LOREM = "The owner and the builder agree that all work is done in a proper manner and that the price holds for ninety days. "
c = canvas.Canvas(P("one page.pdf"), pagesize=(1224, 792)); sheet(c); c.showPage(); c.save()
c = canvas.Canvas(P("set.pdf"), pagesize=(1224, 792))
for i in range(1, 41):
    if i == 17: sheet(c)
    elif i == 23: sheet(c, title="SECOND FLOOR PLAN")
    elif i == 30: c.setFont("Helvetica", 14); c.drawString(100, 700, "SOUTH ELEVATION"); [c.line(100 + j * 5, 100, 100 + j * 5, 400) for j in range(150)]
    else:
        c.setFont("Helvetica", 10); [c.drawString(72, 740 - j * 13, LOREM) for j in range(48)]; c.drawString(72, 60, f"Page {i} of 40")
    c.showPage()
c.save()
b = io.BytesIO(); plan.convert("1").save(b, "TIFF", compression="group4"); plan.save(P("scan.pdf"))
Image.open(P("scan.tif")).save(P("fax.pdf")); 
j2 = io.BytesIO(); plan.save(j2, "JPEG2000"); from pypdf import PdfWriter, PdfReader; from pypdf.generic import *
w = PdfWriter(); pg = w.add_blank_page(700, 500); s = StreamObject(); s._data = j2.getvalue(); s.update({NameObject("/Type"): NameObject("/XObject"), NameObject("/Subtype"): NameObject("/Image"), NameObject("/Width"): NumberObject(1400), NameObject("/Height"): NumberObject(1000), NameObject("/Filter"): NameObject("/JPXDecode")}); r = w._add_object(s); ct = StreamObject(); ct._data = b"q 700 0 0 500 0 0 cm /I Do Q"; pg[NameObject("/Contents")] = w._add_object(ct); pg[NameObject("/Resources")] = DictionaryObject({NameObject("/XObject"): DictionaryObject({NameObject("/I"): r})}); w.write(P("jpx.pdf"))
w = PdfWriter(); w.append(PdfReader(P("one page.pdf"))); w.encrypt("secret"); w.write(P("locked.pdf"))
# video
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=10:duration=8", "-c:v", "libvpx", "-b:v", "150k", P("walk.webm")], check=True)
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=10:duration=4", "-c:v", "libx264", "-pix_fmt", "yuv420p", P("walk.mp4")], check=True)
# words
open(P("notes.txt"), "w").write("The living room is 22 by 16 ft. The ceiling is 9 ft."); open(P("utf16.txt"), "wb").write("Küche 5 m²".encode("utf-16")); open(P("old.txt"), "wb").write("Küche 5 m²".encode("cp1252")); open(P("rooms.csv"), "w").write("room,w,d\nkitchen,18,16\n"); open(P("rooms.tsv"), "w").write("room\tw\td\nbath\t8\t12\n"); open(P("readme.md"), "w").write("# House\n- 2 bedrooms"); open(P("data.json"), "w").write('{"rooms":[{"name":"Den","w":10}]}'); open(P("data.xml"), "w").write("<?xml version='1.0'?><house><room>Den</room></house>"); open(P("noext"), "w").write("Garage 20 x 22 ft"); open(P("strange.qqq"), "wb").write(bytes(random.randrange(256) for _ in range(5000)))
import base64; small = io.BytesIO(); plan.resize((700, 500)).save(small, "PNG"); B = base64.b64encode(small.getvalue()).decode()
open(P("page.html"), "w").write(f"<!doctype html><html><head><title>Listing</title><script>alert(1)</script></head><body><h1>Three rooms</h1><p>Kitchen 18 x 16</p><img alt='plan' src='data:image/png;base64,{B}'></body></html>")
open(P("letter.rtf"), "w").write(r"{\rtf1\ansi\ansicpg1252{\fonttbl{\f0 Arial;}}\f0 Kitchen \'e9 is 18 ft\par Bath \u8211 ? 8 ft{\*\shppict{\pict\pngblip\picw700\pich500 " + small.getvalue().hex() + "}}}")
m = email.message.EmailMessage(); m["From"] = "a@example.com"; m["Subject"] = "Plänе of the house"; m.set_content("See the attached plan. Den is 10 x 12 ft."); m.add_attachment(small.getvalue(), maintype="image", subtype="png", filename="plan attached.png"); open(P("mail.eml"), "wb").write(bytes(m))
import docx; d = docx.Document(); d.add_heading("House"); d.add_paragraph("Living room 22 x 16 ft"); t = d.add_table(1, 2); t.cell(0, 0).text = "Bath"; t.cell(0, 1).text = "8 x 12"; small.seek(0); d.add_picture(small); d.save(P("notes.docx"))
import openpyxl; wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Rooms"; ws.append(["Room", "Width", "Depth"]); ws.append(["Kitchen", 18, 16.5]); wb.save(P("rooms.xlsx"))
import pptx; p = pptx.Presentation(); s = p.slides.add_slide(p.slide_layouts[5]); s.shapes.title.text = "Our floor plan"; small.seek(0); s.shapes.add_picture(small, 0, 0); p.save(P("deck.pptx"))
NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"'
def odf(n, kind, body, pic=False):
    with zipfile.ZipFile(P(n), "w", zipfile.ZIP_DEFLATED) as z: z.writestr("mimetype", "application/vnd.oasis.opendocument." + kind); z.writestr("content.xml", f'<?xml version="1.0"?><office:document-content {NS}><office:body>{body}</office:body></office:document-content>'); z.writestr("META-INF/manifest.xml", "<manifest/>"); pic and z.writestr("Pictures/a.png", small.getvalue())
odf("a.odt", "text", "<office:text><text:h>House</text:h><text:p>Den 10<text:s/>x 12 ft</text:p></office:text>", True); odf("a.ods", "spreadsheet", '<office:spreadsheet><table:table table:name="Rooms"><table:table-row><table:table-cell><text:p>Den</text:p></table:table-cell><table:table-cell table:number-columns-repeated="1000"/></table:table-row></table:table></office:spreadsheet>'); odf("a.odp", "presentation", '<office:presentation><draw:page draw:name="One"><text:p>Hello plan</text:p></draw:page></office:presentation>')
with zipfile.ZipFile(P("a.pages"), "w") as z: z.writestr("Index/Document.iwa", b"\0\1\2"); z.write(P("room.jpg"), "preview.jpg")
json.dump({"tray-house": 1, "plan": {"name": "Sample", "rooms": [{"id": "living", "name": "Living", "type": "living", "x": 0, "y": 0, "w": 20, "d": 15}, {"id": "bed", "name": "Bed", "type": "bedroom", "x": 20, "y": 0, "w": 12, "d": 15}], "openings": []}, "design": {"a": 1}}, open(P("Sample.house.json"), "w"))
# archives
with zipfile.ZipFile(P("all.zip"), "w", zipfile.ZIP_DEFLATED) as z: z.write(P("one page.pdf"), "docs/one page.pdf"); z.write(P("room.jpg"), "photos/room.jpg"); z.write(P("notes.txt"), "notes.txt"); z.writestr("__MACOSX/._x", "x"); z.write(P("notes.docx"), "docs/notes.docx")
with zipfile.ZipFile(P("bomb.zip"), "w", zipfile.ZIP_DEFLATED) as z: z.writestr("a.txt", b"0" * 160_000_000); z.writestr("b.txt", "small room 10 x 10 ft")
raw = bytearray(open(P("bomb.zip"), "rb").read())   # a second one that lies about its size
i = raw.find(b"PK\x01\x02"); raw[i + 24:i + 28] = struct.pack("<I", 1000); open(P("liar.zip"), "wb").write(raw)
inner = open(P("notes.txt"), "rb").read(); data = inner; name = "notes.txt"
for k in range(6): q = io.BytesIO(); z = zipfile.ZipFile(q, "w"); z.writestr(name, data); z.close(); data = q.getvalue(); name = f"deep{k}.zip"
open(P("deep.zip"), "wb").write(data); gzip.open(P("notes2.txt.gz"), "wb").write(b"Attic 12 x 30 ft")
# closed formats
open(P("house.dwg"), "wb").write(b"AC1032" + b"\0" * 4000 + small.getvalue() + b"\0" * 100)
for n in ("house.skp", "house.rvt", "house.3dm", "house.pln"): open(P(n), "wb").write(bytes([0xd0, 0xcf, 0x11, 0xe0]) + bytes(random.randrange(256) for _ in range(3000)))
# DXF
import ezdxf
def dxf(n, unit, k, two=False, far=False):
    d = ezdxf.new("R2010", setup=True); d.header["$INSUNITS"] = unit; m = d.modelspace(); d.layers.add("A-WALL"); d.layers.add("HID").off(); door = d.blocks.new("DOOR"); door.add_line((0, 0), (0, 3 * k)); door.add_arc((0, 0), 3 * k, 0, 90)
    for f in range(2 if two else 1):
        ox = f * 70 * k
        for r, x, y, w, h in ROOMS: m.add_lwpolyline([(ox + x * k, y * k), (ox + (x + w) * k, y * k), (ox + (x + w) * k, (y + h) * k), (ox + x * k, (y + h) * k)], close=True, dxfattribs={"layer": "A-WALL"}); m.add_text(r, height=.8 * k, dxfattribs={"insert": (ox + (x + 1) * k, (y + 2) * k)})
        m.add_mtext("{\\fArial|b1;Porch}\\P8'-0\"", dxfattribs={"insert": (ox + 28 * k, 9 * k), "char_height": .7 * k}); m.add_circle((ox + 30 * k, 5 * k), 2 * k); m.add_blockref("DOOR", (ox + 5 * k, 0)); m.add_blockref("DOOR", (ox + 15 * k, 0), dxfattribs={"xscale": -1, "rotation": 30}); m.add_lwpolyline([(ox + 10 * k, 28 * k, 0, 0, -.5), (ox + 16 * k, 28 * k)], dxfattribs={"layer": "A-WALL"})
        m.add_linear_dim(base=(ox, -4 * k), p1=(ox, 0), p2=(ox + W * k, 0), override={"dimtxt": .8 * k, "dimasz": .5 * k, "dimlfac": 1}).render()
    m.add_line((-500 * k, 0), (500 * k, 90 * k), dxfattribs={"layer": "HID"}); far and m.add_line((90000 * k, 90000 * k), (90001 * k, 90000 * k)); d.saveas(P(n))
dxf("inches.dxf", 1, 12); dxf("meters.dxf", 6, .3048, two=True); dxf("no units.dxf", 0, 304.8, far=True); open(P("bad.dxf"), "w").write("0\nSECTION\n2\nHEADER\n9\n$ACAD")
# IFC
open(P("model.ifc"), "w").write("""ISO-10303-21;
HEADER;FILE_SCHEMA(('IFC4'));ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#10=IFCBUILDINGSTOREY('a',$,'Ground floor',$,$,$,$,$,.ELEMENT.,0.);
#11=IFCBUILDINGSTOREY('b',$,'Upper floor',$,$,$,$,$,.ELEMENT.,2800.);
#20=IFCSPACE('c',$,'101',$,$,$,$,'Kitchen',.ELEMENT.,.INTERNAL.,$);
#21=IFCSPACE('d',$,'201',$,$,$,$,'Bedroom; big',.ELEMENT.,.INTERNAL.,$);
#30=IFCRELAGGREGATES('e',$,$,$,#10,(#20));
#31=IFCRELAGGREGATES('f',$,$,$,#11,(#21));
#40=IFCQUANTITYAREA('NetFloorArea',$,$,20.5,$);
#41=IFCELEMENTQUANTITY('g',$,'Q',$,$,(#40));
#42=IFCRELDEFINESBYPROPERTIES('h',$,$,$,(#20),#41);
#50=IFCDOOR('i',$,'Door',$,$,$,$,$,2100.,900.,$,$,$);
ENDSEC;
END-ISO-10303-21;""")
# 3D: two floors of walls with doors and windows, slabs, a gable roof; feet, z up
import trimesh
def house(slabs=True):
    b = []; box = lambda x0, y0, z0, x1, y1, z1: b.append(trimesh.creation.box(bounds=[[x0, y0, z0], [x1, y1, z1]]))
    def wall(x0, y0, x1, y1, z, holes=()):   # holes: (from, to, sill, head) along the wall
        L = math.hypot(x1 - x0, y1 - y0); h = x1 != x0; T = .25; at = lambda a, c, lo, hi: box(x0 + a, y0 - T, z + lo, x0 + c, y0 + T, z + hi) if h else box(x0 - T, y0 + a, z + lo, x0 + T, y0 + c, z + hi); p = 0
        for a, c, s, e in sorted(holes): at(p, a, 0, 8); s > 0 and at(a, c, 0, s); at(a, c, e, 8); p = c
        at(p, L, 0, 8)
    for f in range(2):
        z = f * 9.0; slabs and box(-.25, -.25, z - 1, W + .25, D + .25, z); w = lambda a: (a, a + 4, 3, 6.5); dr = lambda a: (a, a + 3, 0, 6.8)
        wall(0, 0, W, 0, z, [dr(6), w(14), w(28)] if not f else [w(6), w(28)]); wall(0, D, W, D, z, [w(5), w(28)]); wall(0, 0, 0, D, z, [w(6), w(20)]); wall(W, 0, W, D, z, [w(6), w(20)]); wall(0, 16, W, 16, z, [dr(10), dr(18), dr(30)]); wall(22, 0, 22, 16, z, [(4, 10, 0, 7)]) if not f else wall(14, 0, 14, 16, z, [dr(5)]); wall(16, 16, 16, 28, z); wall(24, 16, 24, 28, z)
    if slabs: box(-.25, -.25, 17, W + .25, D + .25, 17.2)
    v = np.array([[-1, -1, 17.2], [W + 1, -1, 17.2], [W + 1, D + 1, 17.2], [-1, D + 1, 17.2], [-1, D / 2, 26], [W + 1, D / 2, 26]]); b.append(trimesh.Trimesh(v, [[0, 1, 5], [0, 5, 4], [2, 3, 4], [2, 4, 5], [0, 4, 3], [1, 2, 5]])); return trimesh.util.concatenate(b)
h = house(); yup = np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1.]])
def as_(k, y): m = h.copy(); m.apply_scale(k); y and m.apply_transform(yup); return m
s = trimesh.Scene(); s.add_geometry(as_(.3048, True), node_name="Kitchen wall", geom_name="Kitchen wall"); s.export(P("house.glb"))
files = s.export(None, file_type="gltf"); [open(P("sep_" + n if n.endswith(".bin") else "sep.gltf"), "wb").write(d.replace(b'"uri":"', b'"uri":"sep_') if n.endswith("gltf") else d) for n, d in files.items()]
g = json.loads(files["model.gltf"]); [x.__setitem__("uri", "data:application/octet-stream;base64," + base64.b64encode(files[x["uri"]]).decode()) for x in g["buffers"]]; json.dump(g, open(P("embedded.gltf"), "w"))
as_(12, True).export(P("house.obj")); as_(304.8, False).export(P("house.stl")); as_(.3048, False).export(P("house.ply")); as_(.3048, False).export(P("zup.obj")); as_(1000, True).apply_scale(.3048).export(P("yup.stl")); as_(1, False).export(P("feet_ascii.stl"), file_type="stl_ascii"); as_(.3048, False).export(P("house.dae")); q = open(P("house.dae")).read(); assert "Y_UP" in q; open(P("house.dae"), "w").write(q.replace("Y_UP", "Z_UP")); as_(304.8, False).export(P("house.3mf"))
# the same walls, packed with Draco and with meshopt
import DracoPy
m = as_(.3048, True); v = np.asarray(m.vertices, "float32"); f = np.asarray(m.faces, "uint32"); bounds = {"min": v.min(0).tolist(), "max": v.max(0).tolist()}
def glb(n, g, bin):
    j = json.dumps({"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}], **g}).encode(); j += b" " * (-len(j) % 4); bin += b"\0" * (-len(bin) % 4)
    open(P(n), "wb").write(struct.pack("<III", 0x46546c67, 2, 28 + len(j) + len(bin)) + struct.pack("<II", len(j), 0x4e4f534a) + j + struct.pack("<II", len(bin), 0x004e4942) + bin)
def draco():
    d = DracoPy.encode(v, f, quantization_bits=16); got = DracoPy.decode(d); ext = "KHR_draco_mesh_compression"
    glb("draco.glb", {"extensionsUsed": [ext], "extensionsRequired": [ext], "buffers": [{"byteLength": len(d)}], "bufferViews": [{"buffer": 0, "byteLength": len(d)}],
        "accessors": [{"componentType": 5126, "type": "VEC3", "count": len(got.points), **bounds}, {"componentType": 5125, "type": "SCALAR", "count": len(got.faces) * 3}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1, "extensions": {ext: {"bufferView": 0, "attributes": {"POSITION": 0}}}}]}]}, d)
def meshopt():
    js = "import {MeshoptEncoder as E} from 'meshoptimizer'; import fs from 'node:fs'; await E.ready; const [v, f] = process.argv.slice(1).map((p) => fs.readFileSync(p));" \
         "for (const [p, b, n, s, m] of [[process.argv[1], v, v.length / 12, 12, 'ATTRIBUTES'], [process.argv[2], f, f.length / 4, 4, 'TRIANGLES']]) fs.writeFileSync(p, E.encodeGltfBuffer(new Uint8Array(b), n, s, m));"
    a, b = P("v.tmp"), P("f.tmp"); v.tofile(a); f.tofile(b)
    subprocess.run(["node", "--input-type=module", "-e", js, "--", os.path.abspath(a), os.path.abspath(b)], check=True, cwd=os.path.dirname(os.path.abspath(__file__)))
    x, y = open(a, "rb").read(), open(b, "rb").read(); n = len(x); x += b"\0" * (-n % 4); os.remove(a); os.remove(b); ext = "EXT_meshopt_compression"
    view = lambda off, n, stride, count, mode: {"buffer": 1, "byteLength": stride * count, **({"byteStride": stride} if mode == "ATTRIBUTES" else {}), "extensions": {ext: {"buffer": 0, "byteOffset": off, "byteLength": n, "byteStride": stride, "count": count, "mode": mode}}}
    glb("meshopt.glb", {"extensionsUsed": [ext], "extensionsRequired": [ext], "buffers": [{"byteLength": len(x) + len(y)}, {"byteLength": v.nbytes + f.nbytes, "extensions": {ext: {"fallback": True}}}],
        "bufferViews": [view(0, n, 12, len(v), "ATTRIBUTES"), view(len(x), len(y), 4, f.size, "TRIANGLES")],
        "accessors": [{"bufferView": 0, "componentType": 5126, "type": "VEC3", "count": len(v), **bounds}, {"bufferView": 1, "componentType": 5125, "type": "SCALAR", "count": f.size}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1}]}]}, x + y)
draco(); meshopt()
pc = as_(.3048, False); trimesh.PointCloud(trimesh.sample.sample_surface(pc, 8000)[0]).export(P("cloud.ply"))
fx = as_(30.48, True); open(P("house.fbx"), "w").write("; FBX 7.4.0 project file\nFBXHeaderExtension:  {\n\tFBXHeaderVersion: 1003\n\tFBXVersion: 7400\n}\nGlobalSettings:  {\n\tVersion: 1000\n\tProperties70:  {\n\t\tP: \"UpAxis\", \"int\", \"Integer\", \"\",1\n\t\tP: \"UnitScaleFactor\", \"double\", \"Number\", \"\",1\n\t}\n}\nObjects:  {\n\tGeometry: 1001, \"Geometry::\", \"Mesh\" {\n\t\tVertices: *%d {\n\t\t\ta: %s\n\t\t} \n\t\tPolygonVertexIndex: *%d {\n\t\t\ta: %s\n\t\t} \n\t\tGeometryVersion: 124\n\t}\n\tModel: 2001, \"Model::House\", \"Mesh\" {\n\t\tVersion: 232\n\t\tProperties70:  {\n\t\t\tP: \"Lcl Scaling\", \"Lcl Scaling\", \"\", \"A\",1,1,1\n\t\t}\n\t}\n}\nConnections:  {\n\tC: \"OO\",2001,0\n\tC: \"OO\",1001,2001\n}\n" % (fx.vertices.size, ",".join(f"{v:.3f}" for v in fx.vertices.ravel()), fx.faces.size, ",".join(f"{a},{b2},{-c2-1}" for a, b2, c2 in fx.faces)))
from pxr import Usd, UsdGeom, UsdUtils
def usd(n):
    st = Usd.Stage.CreateNew(n); UsdGeom.SetStageUpAxis(st, "Y"); UsdGeom.SetStageMetersPerUnit(st, 1.0); r = UsdGeom.Xform.Define(st, "/House"); st.SetDefaultPrim(r.GetPrim()); q = UsdGeom.Mesh.Define(st, "/House/Walls"); m = as_(.3048, True); q.CreatePointsAttr([tuple(map(float, v)) for v in m.vertices]); q.CreateFaceVertexCountsAttr([3] * len(m.faces)); q.CreateFaceVertexIndicesAttr([int(i) for i in m.faces.ravel()]); st.Save()
usd(P("house.usda")); usd(P("t.usdc")); UsdUtils.CreateNewUsdzPackage(P("t.usdc"), P("scan.usdz")); os.remove(P("t.usdc"))
print(len(os.listdir(out)), "files")
