from pathlib import Path
from docx import Document
from pptx import Presentation
from openpyxl import Workbook
from pypdf import PdfWriter
from pypdf.generic import DictionaryObject, NameObject, DecodedStreamObject
from PIL import Image, ImageDraw
root=Path(__file__).resolve().parent/'fixtures';root.mkdir(exist_ok=True)
def pdf(name,texts):
 w=PdfWriter()
 for value in texts:
  page=w.add_blank_page(width=600,height=800)
  font=DictionaryObject({NameObject('/Type'):NameObject('/Font'),NameObject('/Subtype'):NameObject('/Type1'),NameObject('/BaseFont'):NameObject('/Helvetica')})
  page[NameObject('/Resources')]=DictionaryObject({NameObject('/Font'):DictionaryObject({NameObject('/F1'):w._add_object(font)})})
  stream=DecodedStreamObject();stream.set_data(f'BT /F1 14 Tf 40 700 Td ({value}) Tj ET'.encode())
  page[NameObject('/Contents')]=w._add_object(stream)
 with open(root/name,'wb') as f:w.write(f)
pdf('two-pages.pdf',['Introduction only.','The lunar archive access code is ORBIT-729.'])
pdf('empty.pdf',[''])
w=PdfWriter(clone_from=str(root/'two-pages.pdf'));w.encrypt('secret');w.write(root/'encrypted.pdf')
im=Image.new('RGB',(600,800),'white');ImageDraw.Draw(im).text((50,100),'Scanned document without text layer',fill='black');im.save(root/'scan.pdf','PDF')
w=PdfWriter();w.append(root/'two-pages.pdf',pages=(0,1));w.append(root/'scan.pdf');w.write(root/'mixed.pdf')
d=Document();d.add_heading('Space Laboratory Budget',1);d.add_paragraph('Allocation for the lunar archive.');t=d.add_table(rows=1,cols=2)
t.rows[0].cells[0].text='Instrument';t.rows[0].cells[1].text='Budget'
c=t.add_row().cells;c[0].text='Orion spectrometer';c[1].text='73921 credits';d.save(root/'budget.docx')
p=Presentation()
for title,body in [('Overview','General introduction'),('Methods','Calibration procedures'),('Neptune Findings','The unique telescope passphrase is NEPTUNE-843.')]:
 slide=p.slides.add_slide(p.slide_layouts[1]);slide.shapes.title.text=title;slide.placeholders[1].text=body
p.save(root/'slides.pptx')
w=Workbook();s=w.active;s.title='Archive Metrics';s.append(['Metric','Value']);s.append(['Lunar retention','48271 days']);s.append(['Missing cached formula','=1+2']);w.save(root/'metrics.xlsx')
(root/'bad.pdf').write_bytes(b'not a pdf')
(root/'bad.doc').write_bytes(b'not an ole doc')
(root/'bad.docx').write_bytes(b'PKbroken')
(root/'sample.txt').write_text('The TXT archive key is TEXT-271.\n',encoding='utf-8')
(root/'sample.md').write_text('# Nebula Rules\n\nThe markdown archive key is MARKDOWN-618.\n',encoding='utf-8')
(root/'long.txt').write_text('\n'.join(f'Archive entry {i}: preserve the lunar telescope observation records for the science review team.' for i in range(65)),encoding='utf-8')
print('Fixtures prepared',root)
