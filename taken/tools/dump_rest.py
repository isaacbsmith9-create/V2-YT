import gzip,struct,json,sys
b=gzip.open(sys.argv[1]).read(); n=struct.unpack('<I',b[4:8])[0]; h=json.loads(b[8:8+n])
i=h['bones'].index('pelvis'); json.dump(dict(bones=h['bones'],parent=h['parent'],joints=h['joints'],hip=h['joints'][i*3+1]),open(sys.argv[2],'w'))
print(h['bones'][:8], h['joints'][i*3+1], [(p['kind'],p['n'],p['idx'][1]//3,len(p['morph'])) for p in h['parts']])
