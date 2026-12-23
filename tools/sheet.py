import sys
from PIL import Image
out, cols, w = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); im = [Image.open(f'shots/{n}.jpg') for n in sys.argv[4:]]
h = int(w * im[0].height / im[0].width); o = Image.new('RGB', (cols * w, -(-len(im) // cols) * h))
for k, i in enumerate(im): o.paste(i.resize((w, h)), ((k % cols) * w, (k // cols) * h))
o.save(f'shots/{out}.jpg', quality=86)
