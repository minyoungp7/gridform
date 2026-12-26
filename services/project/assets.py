"""Bounded, local-only asset readers. All placement coordinates use project metres."""
import base64
import hashlib
import json
import math
import struct
import zlib


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(value):
    if not isinstance(value, bytes):
        value = json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()
    return hashlib.sha256(value).hexdigest()


def decode(encoded, name):
    require(isinstance(encoded, str) and encoded, f"Supply {name}.")
    try:
        return base64.b64decode(encoded, validate=True)
    except ValueError:
        raise ValueError(f"Invalid file encoding for {name}.") from None


def png_size(data):
    """Read non-interlaced RGBA8 including row filters. Require both clear and ink pixels."""
    error = "Supply an intact, non-interlaced 8-bit RGBA PNG."
    require(data[:8] == b'\x89PNG\r\n\x1a\n', error)
    pos, compressed, size = 8, bytearray(), None
    while pos < len(data):
        length = int.from_bytes(data[pos:pos+4], 'big')
        end = pos + 12 + length
        kind = data[pos+4:pos+8]
        block = data[pos+8:end-4]
        require(end <= len(data) and zlib.crc32(kind + block) == int.from_bytes(data[end-4:end], 'big'), error)
        if kind == b'IHDR':
            require(pos == 8 and block[8:] == bytes([8, 6, 0, 0, 0]), error)
            size = w, h = struct.unpack('>II', block[:8])
            require(0 < w <= 8192 and 0 < h <= 8192 and w*h <= 8388608, "Logo exceeds 8 megapixels or has invalid dimensions.")
        elif kind == b'IDAT':
            compressed.extend(block)
        elif kind == b'IEND':
            require(end == len(data) and not length, error)
            break
        else:
            require(kind[0] & 32 and kind not in (b'acTL', b'eXIf'), error)
        pos = end
    require(size and kind == b'IEND', error)
    stride = w*4 + 1
    stream = zlib.decompressobj()
    try:
        raw = stream.decompress(compressed, h*stride+1)
    except zlib.error:
        raise ValueError(error) from None
    require(stream.eof and not stream.unused_data and len(raw) == h*stride, error)
    alpha = bytearray(w)
    clear = ink = False
    for start in range(0, len(raw), stride):
        mode = raw[start]
        require(mode <= 4, error)
        if clear and ink:
            continue
        left = corner = 0
        for x, val in enumerate(raw[start+4:start+stride:4]):
            above = alpha[x]
            if mode == 4:
                p = left + above - corner
                pred = min((left, above, corner), key=lambda v: abs(v-p))
            else:
                pred = (0, left, above, (left+above)//2)[mode]
            left = alpha[x] = (val+pred) & 255
            clear |= left == 0
            ink |= left >= 128
            corner = above
    require(clear and ink, "Artwork needs transparent pixels and visible ink.")
    return size


def glb(data, car):
    """One static baked scene. Node names identify meshes, face IDs follow index order."""
    error = "Expected a static GLB 2.0 with one embedded buffer and baked triangle meshes."
    require(len(data) >= 32 and struct.unpack_from('<4sII', data) == (b'glTF', 2, len(data)), error)
    size, tag = struct.unpack_from('<I4s', data, 12)
    require(tag == b'JSON' and size <= 8_000_000 and size+28 <= len(data), error)
    doc = json.loads(data[20:20+size].decode())
    size2, tag = struct.unpack_from('<I4s', data, 20+size)
    buf = memoryview(data)[28+size:]
    require(tag == b'BIN\0' and len(buf) == size2 and doc['asset']['version'] == '2.0', error)
    require(len(doc['buffers']) == 1 and 0 <= size2-doc['buffers'][0]['byteLength'] <= 3, error)
    require(not any(doc.get(k) for k in ('animations','skins','images','textures','extensionsUsed','extensionsRequired')), error)
    require(b'"uri"' not in json.dumps(doc).encode(), "External references are not allowed.")
    require(len(doc['scenes']) == 1 and doc.get('scene',0) == 0 and
            sorted(doc['scenes'][0]['nodes']) == list(range(len(doc['nodes']))), error)
    units = {'m': 1, 'cm': .01, 'mm': .001}
    require(car['units'] in units and car['up'] == '+Y' and car['forward'] == '+Z',
            "Set units to m, cm or mm and bake the model with +Y up and +Z forward.")
    scale = units[car['units']]
    origin = vector(car['origin'], 'origin')
    budget = 4500000

    def read(index, positions):
        nonlocal budget
        require(type(index) is int and index >= 0, error)
        a = doc['accessors'][index]
        require(a['bufferView'] >= 0 and 'sparse' not in a and not a.get('normalized'), error)
        v = doc['bufferViews'][a['bufferView']]
        if positions:
            require(a['type'] == 'VEC3' and a['componentType'] == 5126, error)
            fmt = struct.Struct('<fff')
        else:
            require(a['type'] == 'SCALAR' and a['componentType'] in (5121,5123,5125), error)
            fmt = struct.Struct({5121:'<B',5123:'<H',5125:'<I'}[a['componentType']])
        stride = v.get('byteStride', fmt.size)
        start, off, count = v.get('byteOffset',0), a.get('byteOffset',0), a['count']
        budget -= count
        require(v['buffer'] == 0 and 0 < count and budget >= 0 and 0 <= start and 0 <= off and
                fmt.size <= stride <= 252 and off+(count-1)*stride+fmt.size <= v['byteLength'] and
                start+v['byteLength'] <= len(buf), error)
        return (fmt.unpack_from(buf, start+off+i*stride) for i in range(count))

    meshes = {}
    lo, hi = math.inf, -math.inf
    for node in doc['nodes']:
        name = node['name']
        require(isinstance(name,str) and name.strip() and name not in meshes, "Name every GLB node uniquely.")
        require(not set(node).intersection(('matrix','rotation','scale','translation','children','skin','weights')) and node['mesh'] >= 0,
                f"{name}: bake transforms and flatten the GLB scene first.")
        primitive, = doc['meshes'][node['mesh']]['primitives']
        require(primitive.get('mode',4) == 4 and not primitive.get('targets') and not primitive.get('extensions'), error)
        vertices = [tuple((n-o)*scale for n,o in zip(p, origin)) for p in read(primitive['attributes']['POSITION'],True)]
        require(all(abs(n)<10000 for p in vertices for n in p), error)
        indices = [i for i, in read(primitive['indices'],False)] if 'indices' in primitive else range(len(vertices))
        require(len(indices)%3 == 0 and max(indices) < len(vertices), error)
        zs = [vertices[i][2] for i in indices]
        lo, hi = min(lo,min(zs)), max(hi,max(zs))
        meshes[name] = vertices, indices
    actual = (hi-lo)*1000
    expected = number(car['length_mm'], 'Measured length', positive=True)
    require(abs(actual-expected) <= expected*.01,
            f"Length check failed. Mesh measures {actual:.1f} mm, expected {expected:g} mm (1% tolerance).")
    return meshes, round(actual,3), scale


def number(n, name, positive=False):
    require(type(n) in (float,int) and math.isfinite(n) and abs(n) <= 1e9 and (not positive or n > 0),
            f"{name} must be a finite {'positive ' if positive else ''}number.")
    return n


def vector(v, name, size=3, positive=False):
    require(isinstance(v,list) and len(v) == size, f"{name} needs {size} coordinates.")
    return [number(x,name,positive) for x in v]


def dot(a,b):
    return sum(x*y for x,y in zip(a,b))


def cross(a,b):
    x,y,z = a
    p,q,r = b
    return [y*r-z*q,z*p-x*r,x*q-y*p]


def sub(a,b):
    return [x-y for x,y in zip(a,b)]


def faces(meshes, record):
    mesh, ids = record['mesh'], record['triangles']
    require(mesh in meshes, f"Missing mesh {mesh}.")
    vertices, indices = meshes[mesh]
    require(isinstance(ids,list) and 0 < len(ids) <= 10000 and len(set(ids)) == len(ids) and
            all(type(i) is int and 0 <= i < len(indices)//3 for i in ids), f"{mesh}: invalid triangle IDs.")
    return {(mesh,i): [vertices[j] for j in indices[i*3:i*3+3]] for i in ids}


def subtract_triangle(poly, tri):
    """Split a convex polygon at each triangle half-plane. Keep only exterior pieces."""
    for a,b in zip(tri,tri[1:]+tri[:1]):
        def side(p):
            return (b[0]-a[0])*(p[1]-a[1]) - (b[1]-a[1])*(p[0]-a[0])
        inside, outside = [], []
        for p,q in zip(poly,poly[1:]+poly[:1]):
            u,v = side(p), side(q)
            (inside if u >= 0 else outside).append(p)
            if (u >= 0) != (v >= 0):
                point = [x+(y-x)*u/(u-v) for x,y in zip(p,q)]
                inside.append(point)
                outside.append(point)
        if len(outside) >= 3:
            yield outside
        poly = inside
        if len(poly) < 3:
            break


def check_zone(name, zone, triangles):
    center = vector(zone['center_m'],name)
    right, up = (vector(zone[k],name) for k in ('right','up'))
    require(all(abs(dot(v,v)-1)<1e-5 for v in (right,up)) and abs(dot(right,up))<1e-5,
            f"{name}: use perpendicular unit right and up vectors.")
    normal = cross(right,up)
    w,h = vector(zone['size_mm'],name,2,True)
    require(number(zone['clear_mm'],name) >= 0, f"{name}: negative clear space.")
    x,y = w/2,h/2
    remaining = [[[-x,-y],[x,-y],[x,y],[-x,y]]]
    for face in triangles.values():
        coords = [sub(p,center) for p in face]
        require(all(abs(dot(p,normal)) <= .0001 for p in coords), f"{name}: use a planar patch within 0.1 mm of its pose.")
        tri = [[dot(p,right)*1000,dot(p,up)*1000] for p in coords]
        a,b,c = tri
        require((b[0]-a[0])*(c[1]-a[1]) > (b[1]-a[1])*(c[0]-a[0]), f"{name}: reversed or degenerate face.")
        remaining = [part for poly in remaining for part in subtract_triangle(poly,tri)]
        require(len(remaining) <= 1024, f"{name}: simplify this patch.")
    uncovered = sum(abs(sum(a[0]*b[1]-a[1]*b[0] for a,b in zip(poly,poly[1:]+poly[:1])))/2 for poly in remaining)
    require(uncovered < min(.001,w*h*.000001), f"{name}: slot spills outside the selected triangles.")
