/** Saca emails, enlaces y teléfonos de un texto libre antes de mandarlo a un servicio de IA. */
const esTelefono = t => t.replace(/\D/g, '').length >= 9 && !/^((19|20)\d{2}[\s().-]*)+$/.test(t.trim());

export const sinContacto = texto => String(texto ?? '')
  .replace(/[^\s@]+@[^\s@]+/g, '')
  .replace(/(https?:\/\/|www\.)\S+/gi, '')
  // Al menos 9 dígitos y que no sean años: "2019 - 05" o "2015 - 2020" son fechas, no teléfonos.
  .replace(/\+?\d[\d\s().-]{7,}\d/g, t => (esTelefono(t) ? '' : t));
