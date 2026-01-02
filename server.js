const express = require('express');
const http = require('http');
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(__dirname));

// --- UTILIDADES ---
function crearTableroVacio() { return Array(81).fill(0); }

function shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

// Validador básico de reglas
function esValido(tablero, index, num) {
    const row = Math.floor(index / 9);
    const col = index % 9;
    const boxRow = Math.floor(row / 3) * 3;
    const boxCol = Math.floor(col / 3) * 3;

    for (let i = 0; i < 9; i++) {
        if (tablero[row * 9 + i] === num) return false;
        if (tablero[i * 9 + col] === num) return false;
        const boxIdx = (boxRow + Math.floor(i/3)) * 9 + (boxCol + (i%3));
        if (tablero[boxIdx] === num) return false;
    }
    return true;
}

// Solucionador para generar el tablero lleno
function resolverSudoku(tablero) {
    for (let i = 0; i < 81; i++) {
        if (tablero[i] === 0) {
            const nums = shuffle([1,2,3,4,5,6,7,8,9]);
            for (let num of nums) {
                if (esValido(tablero, i, num)) {
                    tablero[i] = num;
                    if (resolverSudoku(tablero)) return true;
                    tablero[i] = 0;
                }
            }
            return false;
        }
    }
    return true;
}

// --- NUEVO: CONTADOR DE SOLUCIONES ---
// Esta función intenta resolver el tablero y devuelve cuántas soluciones encuentra.
// Si encuentra más de 1, se detiene (porque ya sabemos que no es único).
function contarSoluciones(tablero, limite = 2) {
    let vacio = -1;
    for (let i = 0; i < 81; i++) {
        if (tablero[i] === 0) { vacio = i; break; }
    }

    if (vacio === -1) return 1; // Encontró una solución completa

    let contador = 0;
    for (let num = 1; num <= 9; num++) {
        if (esValido(tablero, vacio, num)) {
            tablero[vacio] = num;
            contador += contarSoluciones(tablero, limite);
            tablero[vacio] = 0; // Backtracking
            if (contador >= limite) return contador; // Ya hay más de 1, abortar
        }
    }
    return contador;
}

function generarPartida(dificultad) {
    console.log(`Generando Sudoku Lógico (Única Solución): ${dificultad}`);
    
    // 1. Crear un tablero resuelto completo
    const solucion = crearTableroVacio();
    resolverSudoku(solucion); 
    
    // 2. Crear copia para ir borrando
    let puzzle = [...solucion];
    
    // 3. Determinar cuántos intentos de borrado haremos según dificultad
    // Nota: En sudokus únicos, no siempre se llega al número exacto de huecos,
    // pero intentaremos borrar lo máximo posible manteniendo la lógica.
    let intentos = 81; 
    
    // Lista de todas las posiciones mezcladas
    let indices = Array.from({length: 81}, (_, i) => i);
    indices = shuffle(indices);

    // Definir límite de celdas llenas (pistas) que queremos dejar
    let pistasObjetivo = 50; // Facil (aprox 30 huecos)
    if (dificultad === 'medio') pistasObjetivo = 35; // Medio (aprox 46 huecos)
    if (dificultad === 'dificil') pistasObjetivo = 28; // Dificil (aprox 53 huecos)
    if (dificultad === 'extremo') pistasObjetivo = 22; // Extremo (muy pocos números)

    // 4. EL ALGORITMO INTELIGENTE
    for (let i = 0; i < 81; i++) {
        let pistasActuales = puzzle.filter(n => n !== 0).length;
        if (pistasActuales <= pistasObjetivo) break; // Ya borramos suficiente

        let idx = indices[i];
        let valorRespaldo = puzzle[idx];

        // A. Intentamos borrar
        puzzle[idx] = 0;

        // B. COPIAMOS el tablero para probar si tiene solución única
        let copiaPuzzle = [...puzzle];
        let soluciones = contarSoluciones(copiaPuzzle);

        // C. Si tiene más de 1 solución, FUE UN ERROR BORRARLO. Lo devolvemos.
        if (soluciones !== 1) {
            puzzle[idx] = valorRespaldo;
        }
        // Si soluciones === 1, se queda borrado (es 0)
    }

    return {
        solucion: solucion.join(''),
        puzzle: puzzle.map(n => n === 0 ? '.' : n.toString()).join('') 
    };
}

// --- ESTADO Y SOCKETS ---
let estadoJuego = {
    codigoSala: null,
    dificultad: 'medio',
    jugadores: [],
    juegoIniciado: false,
    tableroActual: null, 
    solucion: null,
    errores: 0,
    maxErrores: 3,
    inicioTiempo: 0
};

const COLORES = ['#ff0055', '#007bff']; 

io.on('connection', (socket) => {
    
    socket.on('registrar_jugador', (nombre) => {
        let jugador = estadoJuego.jugadores.find(j => j.nombre === nombre);
        if (jugador) {
            jugador.id = socket.id; jugador.online = true;
        } else {
            if (estadoJuego.jugadores.length >= 2) return socket.emit('error_sala', 'Sala llena');
            const color = COLORES[estadoJuego.jugadores.length];
            jugador = { id: socket.id, nombre, esAdmin: estadoJuego.jugadores.length === 0, online: true, color };
            estadoJuego.jugadores.push(jugador);
        }
        socket.emit('registro_exitoso', { esAdmin: estadoJuego.jugadores[0].nombre === nombre, jugadores: estadoJuego.jugadores });
        io.emit('actualizar_info_juego', { jugadores: estadoJuego.jugadores, errores: estadoJuego.errores });
        if (estadoJuego.juegoIniciado) {
            socket.emit('iniciar_juego', { tablero: estadoJuego.tableroActual, dificultad: estadoJuego.dificultad, tiempoTranscurrido: Date.now() - estadoJuego.inicioTiempo });
        }
    });

    socket.on('crear_sala', (dificultad) => {
        estadoJuego.dificultad = dificultad;
        estadoJuego.codigoSala = Math.floor(10000 + Math.random() * 90000).toString();
        
        const datos = generarPartida(dificultad);
        estadoJuego.solucion = datos.solucion;
        estadoJuego.tableroActual = datos.puzzle.split('').map(v => ({ 
            valor: v, notas: [], esFijo: v !== '.', estado: (v !== '.') ? 'fijo' : 'vacio'
        }));
        
        socket.emit('sala_creada', estadoJuego.codigoSala);
    });

    socket.on('unirse_sala', (codigo) => {
        if (codigo !== estadoJuego.codigoSala) return socket.emit('error_codigo', 'Código incorrecto');
        estadoJuego.juegoIniciado = true;
        estadoJuego.inicioTiempo = Date.now();
        estadoJuego.errores = 0;
        io.emit('iniciar_juego', { tablero: estadoJuego.tableroActual, dificultad: estadoJuego.dificultad, tiempoTranscurrido: 0 });
    });

    socket.on('movimiento_cliente', ({ indice, numero, esNota }) => {
        if (!estadoJuego.juegoIniciado) return;
        const celda = estadoJuego.tableroActual[indice];
        
        if (celda.estado === 'fijo' || celda.estado === 'correcto') return;

        if (esNota) {
            if (celda.valor !== '.') return;
            const n = parseInt(numero);
            if (celda.notas.includes(n)) celda.notas = celda.notas.filter(x => x !== n);
            else { celda.notas.push(n); celda.notas.sort(); }
            io.emit('actualizar_casilla', { indice, celda });
        } else {
            // BORRAR
            if (numero === '.') {
                celda.valor = '.'; celda.notas = []; celda.estado = 'vacio';
                io.emit('actualizar_casilla', { indice, celda });
                return;
            }

            const valorCorrecto = estadoJuego.solucion[indice];
            const numeroJugador = numero.toString();
            const numInt = parseInt(numeroJugador);
            
            celda.valor = numeroJugador;
            celda.notas = []; // Borrar notas propias

            if (numeroJugador === valorCorrecto) {
                // CORRECTO Y LIMPIEZA AUTOMATICA DE NOTAS
                celda.estado = 'correcto';
                io.emit('actualizar_casilla', { indice, celda });

                // Limpiar notas vecinas
                const row = Math.floor(indice / 9);
                const col = indice % 9;
                const boxRow = Math.floor(row / 3);
                const boxCol = Math.floor(col / 3);

                estadoJuego.tableroActual.forEach((c, i) => {
                    if (c.valor !== '.' || c.notas.length === 0) return;
                    const r = Math.floor(i / 9);
                    const cl = i % 9;
                    const br = Math.floor(r / 3);
                    const bcl = Math.floor(cl / 3);

                    if (r === row || cl === col || (br === boxRow && bcl === boxCol)) {
                        if (c.notas.includes(numInt)) {
                            c.notas = c.notas.filter(n => n !== numInt);
                            io.emit('actualizar_casilla', { indice: i, celda: c });
                        }
                    }
                });

                if (estadoJuego.tableroActual.every(c => c.valor !== '.' && c.estado !== 'error')) {
                    io.emit('game_over', { gano: true });
                }
            } else {
                celda.estado = 'error';
                estadoJuego.errores++;
                io.emit('actualizar_casilla', { indice, celda });
                io.emit('actualizar_info_juego', { jugadores: estadoJuego.jugadores, errores: estadoJuego.errores });
                if (estadoJuego.errores >= estadoJuego.maxErrores) io.emit('game_over', { gano: false });
            }
        }
    });

    socket.on('seleccionar_celda', (indice) => {
        const j = estadoJuego.jugadores.find(x => x.id === socket.id);
        if(j) socket.broadcast.emit('rival_selecciono', { indice, color: j.color });
    });

    socket.on('reiniciar_partida', ({ cambiarDificultad }) => {
        if (cambiarDificultad) {
            estadoJuego.codigoSala = null;
            estadoJuego.juegoIniciado = false;
            io.emit('volver_lobby');
        } else {
            const datos = generarPartida(estadoJuego.dificultad);
            estadoJuego.solucion = datos.solucion;
            estadoJuego.tableroActual = datos.puzzle.split('').map(v => ({ 
                valor: v, notas: [], esFijo: v !== '.', estado: (v !== '.') ? 'fijo' : 'vacio'
            }));
            estadoJuego.errores = 0;
            estadoJuego.inicioTiempo = Date.now();
            estadoJuego.juegoIniciado = true;
            io.emit('iniciar_juego', { tablero: estadoJuego.tableroActual, dificultad: estadoJuego.dificultad, tiempoTranscurrido: 0 });
            io.emit('actualizar_info_juego', { jugadores: estadoJuego.jugadores, errores: 0 });
        }
    });

    socket.on('disconnect', () => {
        const j = estadoJuego.jugadores.find(x => x.id === socket.id);
        if (j) { j.online = false; io.emit('actualizar_info_juego', { jugadores: estadoJuego.jugadores, errores: estadoJuego.errores }); }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Servidor corriendo en puerto ${PORT}`);
});