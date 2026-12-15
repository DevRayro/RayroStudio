export async function decodeImage(source){
  const blob=source instanceof Blob?source:new Blob([source]);
  if(blob.size>20e6) throw Error('Texture trop volumineuse (20 Mo maximum).');
  const b=new Uint8Array(await blob.slice(0,12).arrayBuffer());
  const isPng=b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71;
  const isJpeg=b[0]===255&&b[1]===216;
  const isWebp=b[0]===82&&b[8]===87&&b[9]===69&&b[10]===66&&b[11]===80;
  if(!isPng&&!isJpeg&&!isWebp) throw Error('Utilise une image PNG, JPG ou WebP.');
  let img;
  try { img=await createImageBitmap(blob); } catch {throw Error('Image de la texture illisible.');}
  if(img.width>4096||img.height>4096) {img.close(); throw Error('Texture limitée à 4 096 px par côté.');}
  return img;
}
