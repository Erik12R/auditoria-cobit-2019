'use strict';

/**
 * Catálogo de organizaciones reales del Ecuador usadas en el formulario de
 * auditoría. El tipo y el sector se completan automáticamente al elegir la
 * empresa y el servidor los valida contra este mismo catálogo.
 *
 * Para agregar una empresa basta con añadir un objeto aquí.
 */
const EMPRESAS = [
  // --------------------------- Sector público ---------------------------
  // https://www.compraspublicas.gob.ec/ProcesoContratacion/compras/PC/resumenAdjudicacionPublicacion.cpe?solicitud=IfqRMIewQA6g_bS0JF3tmaqWk_lwvt8cQFl3zv4TqfA%2C
  { nombre: 'Corporación Nacional de Telecomunicaciones (CNT EP)', ruc: '1768152560001', tipo: 'Pública', sector: 'Telecomunicaciones' },
  // https://esacc.corteconstitucional.gob.ec/storage/api/v1/10_DWL_FL/e2NhcnBldGE6J2VzY3JpdG8nLCB1dWlkOicyYWNkM2ZiMi1jYTIwLTRhNDctYjQ1OS1iMzg2NDgwMTVhNzgucGRmJ30%3D#page=25
  { nombre: 'Empresa Pública de Hidrocarburos del Ecuador (EP Petroecuador)', ruc: '1768153530001', tipo: 'Pública', sector: 'Petróleo y gas' },
  // https://esacc.corteconstitucional.gob.ec/storage/api/v1/10_DWL_FL/e2NhcnBldGE6J2VzY3JpdG8nLCB1dWlkOidiZDY0YjU4My04NmE0LTRlMzYtYTkzNS1lNTFiZjMzNjA4ZTAucGRmJ30%3D#page=16
  { nombre: 'Corporación Eléctrica del Ecuador (CELEC EP)', ruc: '1768152800001', tipo: 'Pública', sector: 'Energía eléctrica' },
  // https://www.cnelep.gob.ec/wp-content/uploads/2016/06/contrato-signed-signed-30653044001715628261.pdf#page=13
  { nombre: 'Corporación Nacional de Electricidad (CNEL EP)', ruc: '0968599020001', tipo: 'Pública', sector: 'Energía eléctrica' },
  // https://www.eeq.com.ec/documents/8361921/8414321/Anexo%2BD-REGLAMENTO%2BINTERNO%2BDE%2BSEGURIDAD%2BHIGIENE%2BY%2BSALUD%2BEN%2BEL%2BTRABAJO%2B%2811%29.pdf/7ac2efdd-8405-325f-da34-7fa6240d4021#page=4
  { nombre: 'Empresa Eléctrica Quito (EEQ)', ruc: '1790053881001', tipo: 'Pública', sector: 'Energía eléctrica' },
  // https://www7.quito.gob.ec/mdmq_ordenanzas/Administraci%C3%B3n%202023-2027/Comisiones%20del%20concejo%20Metropolitano/Codificaci%C3%B3n%20Legislativa/2024/2024-09-20/DOCUMENTOS/Punto%201/RESPUESTAS/26.%20EPMAPS/ANEXOS/Reglamentos/15.%20REG%20HIGIENE.pdf#page=1
  { nombre: 'Empresa Pública Metropolitana de Agua Potable y Saneamiento (EPMAPS)', ruc: '1768154260001', tipo: 'Pública', sector: 'Agua y saneamiento' },
  // https://www.bancodelpacifico.com/proteccion-de-datos-personales
  { nombre: 'Banco del Pacífico', ruc: '0990005737001', tipo: 'Pública', sector: 'Banca' },
  // https://bde.fin.ec/wp-content/uploads/2025/06/Informe_de_auditor%C3%ADa_definitivo_-_bde_dic_2024.pdf#page=12
  { nombre: 'Banco de Desarrollo del Ecuador (BDE)', ruc: '1760002950001', tipo: 'Pública', sector: 'Banca de desarrollo' },
  // https://www.economicoproductivo.gob.ec/wp-content/uploads/downloads/2014/07/Proveedor_-Junio_2014.pdf#page=9
  { nombre: 'Banco Central del Ecuador', ruc: '1760002600001', tipo: 'Pública', sector: 'Banca central' },
  // https://www.iess.gob.ec/documents/10162/32923379/Medio%2Bverificacion%2B-%2BExpropiaciones%2By%2BDonaciones?version=1.0#page=23
  { nombre: 'Instituto Ecuatoriano de Seguridad Social (IESS)', ruc: '1760004650001', tipo: 'Pública', sector: 'Seguridad social' },
  // https://esacc.corteconstitucional.gob.ec/storage/api/v1/10_DWL_FL/e2NhcnBldGE6J2VzY3JpdG8nLCB1dWlkOidmZjIyOWEwMy0yZDdiLTQzNTQtOGY5Zi05MTNkNmQzNDJmY2MucGRmJ30%3D#page=12
  { nombre: 'Ministerio de Salud Pública (MSP)', ruc: '1760001120001', tipo: 'Pública', sector: 'Salud' },
  // https://esacc.corteconstitucional.gob.ec/storage/api/v1/10_DWL_FL/e2NhcnBldGE6J2VzY3JpdG8nLCB1dWlkOidkNGQ0YzYxYy02ZmYxLTRlOTItYmMzNC00NWZlYjhkMjZhNjQucGRmJ30%3D#page=10
  { nombre: 'Ministerio de Educación', ruc: '1760001040001', tipo: 'Pública', sector: 'Educación' },
  // https://www.bolsadevaloresguayaquil.com/emisores/info-emisor.asp?emicodi=D.04
  { nombre: 'Servicio de Rentas Internas (SRI)', ruc: '1760013210001', tipo: 'Pública', sector: 'Administración tributaria' },
  // https://www.aduana.gob.ec/gacnorm/data/2022/03/07/14/anexo_dt_courier_y_paletizadora_%287mar22%29.pdf#page=2
  { nombre: 'Servicio Nacional de Aduana del Ecuador (SENAE)', ruc: '1760013480001', tipo: 'Pública', sector: 'Aduanas' },
  // https://portal.compraspublicas.gob.ec/sercop/wp-content/uploads/2021/02/aviso_de_publicacion_signed.pdf#page=1
  { nombre: 'Agencia Nacional de Tránsito (ANT)', ruc: '1768159650001', tipo: 'Pública', sector: 'Transporte' },
  // https://ciya.utc.edu.ec/uploads/vinculacion/convenios/33985a47d1ecf7882965fd82c4d64198.pdf#page=12
  { nombre: 'Universidad Técnica de Cotopaxi (UTC)', ruc: '0560001270001', tipo: 'Pública', sector: 'Educación superior' },
  // https://repositorio.uce.edu.ec/archivos/rectorado/LOTAIP/2022_LOTAIP/8_AGOSTO/MANEXOunificado.pdf#page=1
  { nombre: 'Universidad Central del Ecuador (UCE)', ruc: '1760005540001', tipo: 'Pública', sector: 'Educación superior' },
  // https://atenea.epn.edu.ec/bitstream/25000/1191/1/Certificado%20RUC%20EPN.pdf#page=1
  { nombre: 'Escuela Politécnica Nacional (EPN)', ruc: '1760005620001', tipo: 'Pública', sector: 'Educación superior' },
  // https://quito.gob.ec/documents/Catastro2020.pdf#page=1
  { nombre: 'Municipio del Distrito Metropolitano de Quito', ruc: '1760003410001', tipo: 'Pública', sector: 'Gobierno local' },
  // https://cotopaxi.gob.ec/radio-cotopaxi/
  { nombre: 'Gobierno Provincial de Cotopaxi', ruc: '0560000110001', tipo: 'Pública', sector: 'Gobierno local' },
  // https://www.consejodecomunicacion.gob.ec/wp-content/uploads/2026/03/LISTADO-MEDIOS-2025.pdf#page=3
  { nombre: 'Ecuador TV', ruc: '1790819345001', tipo: 'Pública', sector: 'Medios de comunicación' },

  // --------------------------- Sector privado ---------------------------
  // https://esacc.corteconstitucional.gob.ec/storage/api/v1/10_DWL_FL/e2NhcnBldGE6J2VzY3JpdG8nLCB1dWlkOidhMjU1YWQ3Zi1lZjBmLTQ3MDAtYWE3OC0zMzFlMDJhNTNmNDAucGRmJ30%3D#page=21
  { nombre: 'Banco Pichincha', ruc: '1790010937001', tipo: 'Privada', sector: 'Banca' },
  // https://www.bancoguayaquil.com/documents/files/Reporte_Integrado_2023_Banco_Guayaquil.pdf#page=258
  { nombre: 'Banco Guayaquil', ruc: '0990049459001', tipo: 'Privada', sector: 'Banca' },
  // https://www.cfn.fin.ec/wp-content/uploads/downloads/2024/02/lotaip/18/31_CONVENIO_GLOBAL_PRODUBANCO_NOTARIADO.pdf#page=27
  { nombre: 'Banco de la Producción (Produbanco)', ruc: '1790368718001', tipo: 'Privada', sector: 'Banca' },
  // https://esacc.corteconstitucional.gob.ec/storage/api/v1/10_DWL_FL/e2NhcnBldGE6J2VzY3JpdG8nLCB1dWlkOiczOGNlMDg2Yi1hNWVmLTRjNjUtYTFhZC1mYTQzZTBjMDkwMTYucGRmJ30%3D#page=15
  { nombre: 'Banco del Austro', ruc: '0190055965001', tipo: 'Privada', sector: 'Banca' },
  // https://www.bolivariano.com/informacion-institucional/politicas-de-privacidad
  { nombre: 'Banco Bolivariano', ruc: '0990379017001', tipo: 'Privada', sector: 'Banca' },
  // https://discovercashback.ec/aviso-politicas-de-privacidad
  { nombre: 'Diners Club del Ecuador', ruc: '1790283380001', tipo: 'Privada', sector: 'Servicios financieros' },
  // https://oec.acreditacion.gob.ec/Consulta/oae_cert_ruc_oec.php
  { nombre: 'Corporación Favorita (Supermaxi)', ruc: '1790016919001', tipo: 'Privada', sector: 'Comercio minorista' },
  // https://mercadodevalores.supercias.gob.ec/mercadovalores/descargadorServlet.jsf?idDocumento=41403&idSeccion=GMV&idTipoDocumento=10#page=4
  { nombre: 'Almacenes Tía S.A.', ruc: '0990017514001', tipo: 'Privada', sector: 'Comercio minorista' },
  // https://www.deprati.com.ec/PoliticaDePrivacidad
  { nombre: 'Almacenes De Prati', ruc: '0990011214001', tipo: 'Privada', sector: 'Comercio minorista' },
  // https://www.agrocalidad.gob.ec/wp-content/uploads/2021/08/MANUAL-REGISTRO-DE-OPERADOR-Medios-de-transporte-productos-y-subp-ca%CC%81rnicos.pdf#page=22
  { nombre: 'Procesadora Nacional de Alimentos (Pronaca)', ruc: '1790319857001', tipo: 'Privada', sector: 'Alimentos' },
  // https://mercadodevalores.supercias.gob.ec/mercadovalores/descargadorServlet.jsf?idDocumento=52714&idSeccion=GMV&idTipoDocumento=10#page=63
  { nombre: 'La Fabril', ruc: '1390012949001', tipo: 'Privada', sector: 'Industria' },
  // https://mercadodevalores.supercias.gob.ec/mercadovalores/descargadorServlet.jsf?idDocumento=35834&idSeccion=GMV&idTipoDocumento=10#page=7
  { nombre: 'Distribuidora Farmacéutica Ecuatoriana (Difare)', nombreAnterior: 'Grupo Difare (Fybeca / Sana Sana)', ruc: '0990858322001', tipo: 'Privada', sector: 'Farmacéutico' },
  // https://mercadodevalores.supercias.gob.ec/mercadovalores/descargadorServlet.jsf?idDocumento=36314&idSeccion=GMV&idTipoDocumento=10#page=10
  { nombre: 'FARCOMED (Fybeca / Sana Sana)', ruc: '1790710319001', tipo: 'Privada', sector: 'Farmacéutico' },
  // https://www.cervecerianacional.ec/sites/g/files/seuoyk1251/files/2024-07/PoliticaSelecciondePersonal-Final.pdf#page=1
  { nombre: 'Cervecería Nacional', ruc: '0990023549001', tipo: 'Privada', sector: 'Bebidas' },
  // https://www.holcim.com.ec/sites/ecuador/files/documents/2020.07.14_-_denuncia_asociacion_ilicita_-_fraude_procesal.pdf?v=0d67cf34#page=2
  { nombre: 'Holcim Ecuador', ruc: '0990293244001', tipo: 'Privada', sector: 'Construcción' },
  // https://mercadodevalores.supercias.gob.ec/mercadovalores/descargadorServlet.jsf?idDocumento=46593&idSeccion=GMV&idTipoDocumento=10#page=11
  { nombre: 'Nestlé Ecuador', ruc: '0990032246001', tipo: 'Privada', sector: 'Alimentos' },
  // https://www.sri.gob.ec/o/sri-portlet-biblioteca-alfresco-internet/descargar?id=602bb150-b140-48d2-9166-63b416b25e3b&nombre=NAC-DGERCGC26-00000003.pdf#page=15
  { nombre: 'Unilever Ecuador', ruc: '1791321596001', tipo: 'Privada', sector: 'Consumo masivo' },
  // https://www.economicoproductivo.gob.ec/wp-content/uploads/downloads/2015/01/proveedor_diciembre_2014_parte2.pdf#page=23
  { nombre: 'Claro Ecuador (CONECEL)', ruc: '1791251237001', tipo: 'Privada', sector: 'Telecomunicaciones' },
  // https://www.arcotel.gob.ec/wp-content/uploads/2021/09/RESOLUCI%C3%93N-ARCOTEL-CZO2-RPAS-2021-038.pdf#page=2
  { nombre: 'Movistar Ecuador (Otecel)', ruc: '1791256115001', tipo: 'Privada', sector: 'Telecomunicaciones' },
  // https://mercadodevalores.supercias.gob.ec/mercadovalores/descargadorServlet.jsf?idDocumento=37660&idSeccion=GMV&idTipoDocumento=10#page=12
  { nombre: 'Automotores y Anexos (AYASA)', nombreAnterior: 'Automotores y Anexos (Aymesa)', ruc: '1790014797001', tipo: 'Privada', sector: 'Automotriz' },
  // https://www.sri.gob.ec/o/sri-portlet-biblioteca-alfresco-internet/descargar/d4299593-f29e-4092-8f06-117828366918/a%EF%BF%BDo%2B2010%2B-Ranking%2B5000.pdf#page=1
  { nombre: 'AYMESA', ruc: '1790023931001', tipo: 'Privada', sector: 'Automotriz' },
  // https://www.sce.gob.ec/sitio/wp-content/uploads/2024/08/Resolucion-27-10-2023-EXP-SCE-IGT-INICAPMAPR-4-2023-14h23.pdf#page=2
  { nombre: 'General Motors Ecuador', ruc: '1790598012001', tipo: 'Privada', sector: 'Automotriz' },
  // https://www.iess.gob.ec/documents/10162/8159008/parte14?version=1.0#page=27
  { nombre: 'Corporación Quiport (Aeropuerto de Quito)', ruc: '1791844416001', tipo: 'Privada', sector: 'Transporte aeroportuario' },

  // ------------------- Economía popular y solidaria ---------------------
  // https://www.tarjetasjep.com/documents/20181/0/TERMINOS%2BY%2BCONDICIONES%2BCAMPA%C3%91A%2BTC%2BBALCK%2BFRIDAY%2BY%2BNAVIDAD.pdf/52fad680-1e71-4537-bd10-d79d5c51201e?version=1.0#page=7
  { nombre: 'Cooperativa de Ahorro y Crédito Juventud Ecuatoriana Progresista (JEP)', ruc: '0190115798001', tipo: 'Social y Solidaria', sector: 'Servicios financieros' },
  // https://mercadodevalores.supercias.gob.ec/mercadovalores/descargadorServlet.jsf?idDocumento=50870&idSeccion=GMV&idTipoDocumento=10#page=4
  { nombre: 'Cooperativa de Ahorro y Crédito Jardín Azuayo', ruc: '0190155722001', tipo: 'Social y Solidaria', sector: 'Servicios financieros' },
];

const TIPOS_EMPRESA = ['Pública', 'Privada', 'Mixta', 'Social y Solidaria'];

function buscarEmpresa(nombre) {
  const objetivo = String(nombre || '').trim().toLowerCase();
  return EMPRESAS.find((e) => (e.nombre.toLowerCase() === objetivo || e.nombreAnterior?.toLowerCase() === objetivo)) || null;
}

function empresasConRuc(disponibles) {
  const porNombre = new Map(EMPRESAS.map(empresa => [empresa.nombre, empresa.ruc]));
  return disponibles
    .map(empresa => ({ ...empresa, ruc: empresa.ruc || porNombre.get(empresa.nombre) }))
    .filter(empresa => empresa.ruc);
}

const catalogoEmpresas = { EMPRESAS, TIPOS_EMPRESA, buscarEmpresa, empresasConRuc };
if (typeof module !== 'undefined' && module.exports) module.exports = catalogoEmpresas;
else window.catalogoEmpresas = catalogoEmpresas;
