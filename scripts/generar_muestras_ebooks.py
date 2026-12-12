"""Genera las paginas de muestra de cada eBook para /elige-tus-ebooks.

Uso: python3 -I scripts/generar_muestras_ebooks.py <url_api> <carpeta_pdfs> <salida>
Por cada eBook de la API busca su PDF en seed-archivos y guarda 3 paginas en
webp (indice + 2 interiores) como <slug>-1.webp, -2, -3. Solo muestra: baja
resolucion, no se puede imprimir la receta completa desde aqui.
"""
import json, os, re, subprocess, sys, tempfile, unicodedata, urllib.request
from PIL import Image, ImageFilter, ImageDraw

api, carpeta, salida = sys.argv[1:4]
os.makedirs(salida, exist_ok=True)
VACIAS = {'de', 'y', 'para', 'paquete', 'el', 'la', 'los', 'las'}

def clave(t):
    t = unicodedata.normalize('NFD', t.lower()).encode('ascii', 'ignore').decode()
    return ''.join(w for w in re.split(r'[^a-z0-9]+', t) if w and w not in VACIAS)

pdfs = {}
for d in os.listdir(carpeta):
    ruta = os.path.join(carpeta, d)
    if not os.path.isdir(ruta):
        continue
    for f in os.listdir(ruta):
        if f.lower().endswith('.pdf'):
            pdfs[clave(d)] = os.path.join(ruta, f)

ebooks = json.load(urllib.request.urlopen(api))['ebooks']
faltan = []
for e in ebooks:
    pdf = pdfs.get(clave(e['slug'])) or pdfs.get(clave(e['titulo']))
    if not pdf:
        faltan.append(e['titulo']); continue
    info = subprocess.run(['pdfinfo', pdf], capture_output=True, text=True).stdout
    n = int(re.search(r'Pages:\s+(\d+)', info).group(1))
    indice = None
    for p in range(2, min(n, 10) + 1):
        txt = subprocess.run(['pdftotext', '-f', str(p), '-l', str(p), pdf, '-'], capture_output=True, text=True).stdout.lower()
        if 'índice' in txt or 'indice' in txt or 'contenido' in txt:
            indice = p; break
    paginas = [indice or 2, max(3, round(n * 0.35)), max(4, round(n * 0.55))]
    with tempfile.TemporaryDirectory() as tmp:
        for i, p in enumerate(paginas, 1):
            base = os.path.join(tmp, f'p{i}')
            subprocess.run(['pdftoppm', '-f', str(p), '-l', str(p), '-r', '70', '-jpeg', '-singlefile', pdf, base], check=True)
            im = Image.open(base + '.jpg').convert('RGB')
            im.thumbnail((640, 900))
            if i > 1:
                # La receta se ve, pero la mitad de abajo va borrosa: es muestra.
                y = int(im.height * 0.5)
                abajo = im.crop((0, y, im.width, im.height)).filter(ImageFilter.GaussianBlur(7))
                im.paste(abajo, (0, y))
            im.save(os.path.join(salida, f"{e['slug']}-{i}.webp"), 'WEBP', quality=72)
    print('ok', e['slug'], paginas)
print('SIN PDF:', faltan)
