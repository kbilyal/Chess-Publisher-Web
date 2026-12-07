import {crc32,deflateRawSync} from 'node:zlib';
export function fixture(rating=1700, full=false) {
  const name=Buffer.from('list.txt');
  const line=(id,name)=>String(id).padEnd(15)+name.padEnd(61)+'NOR M GM '+rating+' 0 10 1990';
  const raw=Buffer.from(full?'ID Name\n'+Array.from({length:5100},(_,i)=>line(3000000+i,'Test player '+i)).concat(line(1503014,'Carlsen, Magnus')).join('\n'):'ID Name Rating\n'+Array.from({length:80},(_,i)=>String(100000+i)+' Test Player '+rating+'\n').join(''));
  const packed=deflateRawSync(raw), local=Buffer.alloc(30), central=Buffer.alloc(46), end=Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(8,8);
  local.writeUInt32LE(crc32(raw),14);local.writeUInt32LE(packed.length,18);local.writeUInt32LE(raw.length,22);local.writeUInt16LE(name.length,26);
  central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(8,10);
  central.writeUInt32LE(crc32(raw),16);central.writeUInt32LE(packed.length,20);central.writeUInt32LE(raw.length,24);central.writeUInt16LE(name.length,28);
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);
  end.writeUInt32LE(central.length+name.length,12);end.writeUInt32LE(local.length+name.length+packed.length,16);
  return Buffer.concat([local,name,packed,central,name,end]);
}
