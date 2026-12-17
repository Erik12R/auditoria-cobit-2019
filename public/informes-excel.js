'use strict';

(() => {
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const hojaNS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const relacionesNS = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const documentoNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const tiposNS = 'http://schemas.openxmlformats.org/package/2006/content-types';
  const xml = '<?xml version="1.0" encoding="UTF-8"?>';
  const anchos = [34, 25, 32, 24, 22, 24, 20, 16];
  const entidades = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

  function escapar(texto) {
    return texto.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
      .replace(/_x[\da-f]{4}_/gi, (codigo) => '_x005F_' + codigo.slice(1))
      .replace(/[&<>]/g, (caracter) => entidades[caracter]);
  }

  function obtenerFilas(informe) {
    const texto = (elemento) => elemento?.textContent.trim().replace(/\s+/g, ' ') || '';
    return Array.from(informe.querySelectorAll(
      '.report-kicker, h2, h3, h4, p, .report-meta dt, .objective-block header .badge, tr, .report-sign > div',
    ), (elemento) => {
      if (elemento.tagName === 'TR') {
        const celdas = Array.from(elemento.cells);
        const valores = celdas.map((celda) => {
          const valor = texto(celda);
          return celda.classList.contains('num') && /^-?\d+(\.\d+)?$/.test(valor) ? Number(valor) : valor;
        });
        return { valores, destacado: celdas.every((celda) => celda.tagName === 'TH') };
      }
      if (elemento.tagName === 'DT') {
        return { valores: [texto(elemento), texto(elemento.nextElementSibling)] };
      }
      return { valores: [texto(elemento)], anchoCompleto: true, destacado: /^H[234]$/.test(elemento.tagName) };
    });
  }

  function generarHoja(filas) {
    const cantidad = filas.reduce((max, fila) => Math.max(max, fila.valores.length), 1);
    const ultimaColumna = String.fromCharCode(64 + cantidad);
    const columnas = anchos.slice(0, cantidad);
    const anchoTotal = columnas.reduce((suma, ancho) => suma + ancho, 0);
    const fusiones = [];
    const datos = filas.map(({ valores, destacado, anchoCompleto }, i) => {
      const fila = i + 1;
      if (anchoCompleto && cantidad > 1) fusiones.push(`<mergeCell ref="A${fila}:${ultimaColumna}${fila}"/>`);
      const celdas = valores.map((valor, j) => {
        const referencia = String.fromCharCode(65 + j) + fila;
        const atributos = `r="${referencia}" s="${destacado ? 1 : 0}"`;
        return typeof valor === 'number' && Number.isFinite(valor)
          ? `<c ${atributos}><v>${valor}</v></c>`
          : `<c ${atributos} t="inlineStr"><is><t xml:space="preserve">${escapar(String(valor))}</t></is></c>`;
      }).join('');
      const lineas = valores.reduce((max, valor, j) => {
        const ancho = anchoCompleto ? anchoTotal : columnas[j];
        return Math.max(max, Math.ceil(String(valor).length / (ancho * 0.85)));
      }, 1);
      const altura = Math.min(409, Math.max(19, lineas * 16 + 4));
      return `<row r="${fila}" ht="${altura}" customHeight="1">${celdas}</row>`;
    }).join('');
    const cols = columnas.map((ancho, i) => `<col min="${i + 1}" max="${i + 1}" width="${ancho}" customWidth="1"/>`).join('');
    const combinadas = fusiones.length ? `<mergeCells count="${fusiones.length}">${fusiones.join('')}</mergeCells>` : '';
    return `${xml}<worksheet xmlns="${hojaNS}"><cols>${cols}</cols><sheetData>${datos}</sheetData>${combinadas}</worksheet>`;
  }

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) {
        crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  // ZIP sin compresión. Los informes contienen pocos datos y solo requieren entradas de texto.
  function empaquetar(archivos) {
    const encoder = new TextEncoder();
    const bloques = [];
    const directorio = [];
    let inicioDirectorio = 0;
    let tamanoDirectorio = 0;
    for (const [ruta, contenido] of Object.entries(archivos)) {
      const nombre = encoder.encode(ruta);
      const datos = encoder.encode(contenido);
      const crc = crc32(datos);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(12, 33, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, datos.length, true);
      local.setUint32(22, datos.length, true);
      local.setUint16(26, nombre.length, true);
      bloques.push(local.buffer, nombre, datos);

      const central = new DataView(new ArrayBuffer(46));
      central.setUint32(0, 0x02014b50, true);
      central.setUint16(4, 20, true);
      central.setUint16(6, 20, true);
      central.setUint16(14, 33, true);
      central.setUint32(16, crc, true);
      central.setUint32(20, datos.length, true);
      central.setUint32(24, datos.length, true);
      central.setUint16(28, nombre.length, true);
      central.setUint32(42, inicioDirectorio, true);
      directorio.push(central.buffer, nombre);
      inicioDirectorio += local.byteLength + nombre.length + datos.length;
      tamanoDirectorio += central.byteLength + nombre.length;
    }
    const fin = new DataView(new ArrayBuffer(22));
    fin.setUint32(0, 0x06054b50, true);
    fin.setUint16(8, directorio.length / 2, true);
    fin.setUint16(10, directorio.length / 2, true);
    fin.setUint32(12, tamanoDirectorio, true);
    fin.setUint32(16, inicioDirectorio, true);
    return new Blob([...bloques, ...directorio, fin.buffer], { type: mime });
  }

  function exportar(informe, tipo, codigo) {
    const nombreHoja = tipo === 'tecnico' ? 'Informe técnico' : 'Informe ejecutivo';
    const estilos = `<styleSheet xmlns="${hojaNS}">
      <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
      <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCEAF8"/><bgColor indexed="64"/></patternFill></fill></fills>
      <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="2">
        <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
        <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
      </cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
    </styleSheet>`;
    const blob = empaquetar({
      '[Content_Types].xml': `${xml}<Types xmlns="${tiposNS}">
        <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
        <Default Extension="xml" ContentType="application/xml"/>
        <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
        <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
        <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
      </Types>`,
      '_rels/.rels': `${xml}<Relationships xmlns="${relacionesNS}"><Relationship Id="rId1" Type="${documentoNS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      'xl/workbook.xml': `${xml}<workbook xmlns="${hojaNS}" xmlns:r="${documentoNS}"><sheets><sheet name="${nombreHoja}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': `${xml}<Relationships xmlns="${relacionesNS}">
        <Relationship Id="rId1" Type="${documentoNS}/worksheet" Target="worksheets/sheet1.xml"/>
        <Relationship Id="rId2" Type="${documentoNS}/styles" Target="styles.xml"/>
      </Relationships>`,
      'xl/worksheets/sheet1.xml': generarHoja(obtenerFilas(informe)),
      'xl/styles.xml': xml + estilos,
    });
    return { blob, nombre: `${tipo}-${codigo}.xlsx` };
  }

  if (typeof module !== 'undefined') module.exports = { exportar };
  else window.informesExcel = { exportar };
})();
