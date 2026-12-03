# GradeOS · Calculadora de notas

Web para llevar las notas de clase por asignatura y saber qué necesitas para aprobar.

**Demo:** https://alvarog-code.github.io/calculadora-notas/

## Funciones

- Asignaturas predefinidas: Redes, Implantación de Sistemas, Bases de Datos, Lenguaje de Marcas y Fundamentos de Hardware (puedes añadir, renombrar o borrar).
- Por cada prueba (parcial, tarea/práctica o examen final): nombre, porcentaje y nota.
- Calcula:
  - **Media actual** ponderada sobre lo ya evaluado.
  - **Puntos acumulados** sobre 10.
  - **Nota prevista** si mantienes la media.
  - **Nota necesaria en el examen final** para aprobar.
  - **Media necesaria en lo pendiente**.
- Nota de aprobado configurable y nota mínima opcional en exámenes para hacer media.
- Simulador: qué nota final sacas según lo que saques en lo pendiente.
- Panel resumen con todas las asignaturas.
- Los datos se guardan en `localStorage` del navegador. Exportar/importar copia en JSON.

## Uso

Abre `index.html` o la web de GitHub Pages. No necesita instalación ni servidor.
