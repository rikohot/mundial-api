const express = require('express');
const axios = require('axios');
const app = express();
const PORT = process.env.PORT || 3000;

const TOKEN = "c9662367dc484a6e85d08440720ff764";

// Función para calcular tiempo estimado del partido
function calcularTiempoEstimado(utcDate, status) {
    if (status !== 'IN_PLAY' && status !== 'LIVE' && status !== 'PAUSED') {
        return { minuto: '', texto: '' };
    }

    const inicioPartido = new Date(utcDate);
    const ahora = new Date();
    const diferenciaMs = ahora - inicioPartido;
    const minutosTranscurridos = Math.floor(diferenciaMs / 60000);
    
    // Si el partido está en pausa, usar el tiempo hasta ahora
    if (status === 'PAUSED') {
        return { 
            minuto: '45', 
            texto: `⏸️ ENTRETIEMPO (${Math.min(minutosTranscurridos, 45)}')` 
        };
    }
    
    // Si está en juego
    if (status === 'IN_PLAY' || status === 'LIVE') {
        // Si pasaron más de 45 min, es segundo tiempo
        if (minutosTranscurridos > 45) {
            const segundoTiempo = Math.min(minutosTranscurridos - 45, 45);
            // Añadir tiempo de lesión si pasó de 90'
            if (minutosTranscurridos > 90) {
                const lesion = minutosTranscurridos - 90;
                return { 
                    minuto: `90+${lesion}`, 
                    texto: `🔴 EN VIVO - 90+${lesion}'` 
                };
            }
            return { 
                minuto: `${45 + segundoTiempo}`, 
                texto: `🔴 EN VIVO - ${45 + segundoTiempo}'` 
            };
        }
        
        return { 
            minuto: `${minutosTranscurridos}`, 
            texto: `🔴 EN VIVO - ${minutosTranscurridos}'` 
        };
    }
    
    return { minuto: '', texto: status };
}

// Función para obtener el marcador con formato bonito
function getScore(match) {
    const score = match.score;
    if (!score) return '';
    
    const homeScore = score.fullTime?.home ?? score.halfTime?.home ?? score.extraTime?.home ?? 0;
    const awayScore = score.fullTime?.away ?? score.halfTime?.away ?? score.extraTime?.away ?? 0;
    
    // Si está en juego, mostrar marcador actualizado
    if (match.status === 'IN_PLAY' || match.status === 'LIVE' || match.status === 'PAUSED') {
        const currentHome = score.halfTime?.home ?? score.fullTime?.home ?? 0;
        const currentAway = score.halfTime?.away ?? score.fullTime?.away ?? 0;
        return `${currentHome} - ${currentAway}`;
    }
    
    return `${homeScore} - ${awayScore}`;
}

// Función para obtener el estado del partido con emoji y detalles
function getStatusDetails(match) {
    const status = match.status;
    const score = match.score;
    
    // Casos especiales
    if (status === 'PAUSED') {
        return {
            emoji: '⏸️',
            texto: 'PAUSA / ENTRETIEMPO',
            minuto: score?.minute || '45'
        };
    }
    
    if (status === 'IN_PLAY' || status === 'LIVE') {
        const minuto = score?.minute || calcularTiempoEstimado(match.utcDate, status).minuto;
        const tiempo = score?.extraTime ? 'ET' : '';
        const lesion = score?.injuryTime ? `+${score.injuryTime}'` : '';
        return {
            emoji: '🔴',
            texto: `EN VIVO - ${tiempo}${minuto}'${lesion}`,
            minuto: minuto
        };
    }
    
    if (status === 'FINISHED') {
        return {
            emoji: '✅',
            texto: 'FINALIZADO',
            minuto: 'FT'
        };
    }
    
    if (status === 'TIMED' || status === 'SCHEDULED') {
        return {
            emoji: '⏳',
            texto: 'PROGRAMADO',
            minuto: ''
        };
    }
    
    if (status === 'POSTPONED') {
        return {
            emoji: '📅',
            texto: 'APLAZADO',
            minuto: ''
        };
    }
    
    if (status === 'CANCELLED') {
        return {
            emoji: '❌',
            texto: 'CANCELADO',
            minuto: ''
        };
    }
    
    return {
        emoji: '📌',
        texto: status,
        minuto: ''
    };
}

// Función para obtener el día de la semana en español
function getDaySpanish(dateStr) {
    const date = new Date(dateStr);
    const dias = ['DOMINGO', 'LUNES', 'MARTES', 'MIÉRCOLES', 'JUEVES', 'VIERNES', 'SÁBADO'];
    const meses = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
    return `${dias[date.getDay()]} ${date.getDate()} DE ${meses[date.getMonth()]}`;
}

// Función para generar barras de progreso del partido
function getProgressBar(minute, total = 90) {
    if (!minute || minute === '?' || minute === 'FT' || minute === '') return '';
    const numMinute = parseInt(minute);
    if (isNaN(numMinute)) return '';
    
    const porcentaje = Math.min((numMinute / total) * 100, 100);
    const barLength = 20;
    const filled = Math.round((porcentaje / 100) * barLength);
    const empty = barLength - filled;
    
    const bar = '█'.repeat(filled) + '░'.repeat(empty);
    return bar;
}

app.get('/mundial', async (req, res) => {
    try {
        console.log('🌍 Consultando API del Mundial...');
        const response = await axios.get('https://api.football-data.org/v4/competitions/WC/matches', {
            headers: { 'X-Auth-Token': TOKEN }
        });

        // Obtener todos los partidos del Mundial
        const allMatches = response.data.matches;

        // 1. FILTRAR: Solo partidos de junio 2026 o en curso
        const hoy = new Date();
        const mesActual = hoy.getMonth();
        const añoActual = hoy.getFullYear();

        const partidosFiltrados = allMatches.filter(m => {
            const fechaPartido = new Date(m.utcDate);
            const esDeJunio = fechaPartido.getMonth() === mesActual && fechaPartido.getFullYear() === añoActual;
            const estaEnCurso = m.status === 'IN_PLAY' || m.status === 'LIVE' || m.status === 'PAUSED';
            return esDeJunio || estaEnCurso;
        });

        // 2. ORDENAR: Primero los que están en vivo, luego por fecha
        partidosFiltrados.sort((a, b) => {
            const aPriority = a.status === 'IN_PLAY' || a.status === 'LIVE' || a.status === 'PAUSED' ? 0 : 1;
            const bPriority = b.status === 'IN_PLAY' || b.status === 'LIVE' || b.status === 'PAUSED' ? 0 : 1;
            if (aPriority !== bPriority) return aPriority - bPriority;
            return new Date(a.utcDate) - new Date(b.utcDate);
        });

        // 3. TOMAR los primeros 15 partidos
        const totalMatches = partidosFiltrados.slice(0, 15);

        // ========== CONSTRUIR RESPUESTA ==========
        let output = "";
        output += "╔══════════════════════════════════════════════════════════════╗\n";
        output += "║        🏆  MUNDIAL 2026 - PARTIDOS EN VIVO  🏆            ║\n";
        output += "╚══════════════════════════════════════════════════════════════╝\n\n";

        if (totalMatches.length === 0) {
            output += "  ❌ No se encontraron partidos para junio 2026\n";
            output += "  📌 Verifica tu conexión o token de API\n";
        } else {
            // Contar partidos en vivo
            const enVivo = totalMatches.filter(m => m.status === 'IN_PLAY' || m.status === 'LIVE');
            const enPausa = totalMatches.filter(m => m.status === 'PAUSED');
            
            if (enVivo.length > 0) {
                output += `  🔴 ${enVivo.length} PARTIDO(S) EN VIVO\n`;
            }
            if (enPausa.length > 0) {
                output += `  ⏸️ ${enPausa.length} PARTIDO(S) EN PAUSA\n`;
            }
            if (enVivo.length > 0 || enPausa.length > 0) {
                output += "\n";
            }

            let fechaAnterior = "";
            totalMatches.forEach((m, index) => {
                const fechaPartido = new Date(m.utcDate);
                const diaSemana = getDaySpanish(m.utcDate);
                const hora = fechaPartido.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

                // Separador por día
                if (diaSemana !== fechaAnterior) {
                    if (fechaAnterior !== "") output += "\n";
                    output += `  📅 ${diaSemana}\n`;
                    output += "  ───────────────────────────────────────────────────────\n";
                    fechaAnterior = diaSemana;
                }

                // Obtener nombres de equipos
                let homeName = m.homeTeam.shortName || m.homeTeam.name || "Por definir";
                let awayName = m.awayTeam.shortName || m.awayTeam.name || "Por definir";

                // Obtener marcador
                const marcador = getScore(m);
                
                // Obtener información de tiempo
                let tiempoInfo = { minuto: '', texto: '' };
                if (m.status === 'IN_PLAY' || m.status === 'LIVE' || m.status === 'PAUSED') {
                    // Intentar obtener minuto de la API, si no, calcular estimado
                    let minuto = m.score?.minute;
                    if (!minuto || minuto === '?') {
                        // Calcular tiempo estimado
                        tiempoInfo = calcularTiempoEstimado(m.utcDate, m.status);
                    } else {
                        tiempoInfo = {
                            minuto: minuto,
                            texto: `🔴 EN VIVO - ${minuto}'`
                        };
                    }
                }

                // Formato del partido
                const homePadded = homeName.padEnd(18);
                const awayPadded = awayName.padStart(18);
                
                // Cabecera del partido
                output += `  ⏰ ${hora}  ${homePadded} vs ${awayPadded}\n`;
                
                // Marcador con formato
                if (marcador && (m.status === 'IN_PLAY' || m.status === 'LIVE' || m.status === 'PAUSED' || m.status === 'FINISHED')) {
                    output += `     🏆 ${marcador}`;
                    
                    // Mostrar minuto si está en juego
                    if (tiempoInfo.minuto && tiempoInfo.minuto !== 'FT' && tiempoInfo.minuto !== '') {
                        output += `  |  ⏱️ ${tiempoInfo.minuto}'`;
                    }
                    output += "\n";
                }
                
                // Estado detallado con emoji
                if (m.status === 'PAUSED') {
                    output += `     📌 ⏸️ PAUSA / ENTRETIEMPO (${tiempoInfo.minuto || '45'}') \n`;
                } else if (m.status === 'IN_PLAY' || m.status === 'LIVE') {
                    output += `     📌 ${tiempoInfo.texto || '🔴 EN VIVO'}\n`;
                } else {
                    const statusInfo = getStatusDetails(m);
                    output += `     📌 ${statusInfo.emoji} ${statusInfo.texto}\n`;
                }
                
                // Barra de progreso (solo si está en juego)
                if (tiempoInfo.minuto && (m.status === 'IN_PLAY' || m.status === 'LIVE')) {
                    const barra = getProgressBar(tiempoInfo.minuto);
                    if (barra) {
                        output += `     📊 [${barra}] ${tiempoInfo.minuto}min / 90min\n`;
                    }
                }
                
                // Mostrar estadio si está disponible
                if (m.venue) {
                    output += `     🏟️  ${m.venue}\n`;
                }
                
                // Mostrar fase del torneo
                if (m.stage) {
                    const fase = m.stage.replace('_', ' ').toUpperCase();
                    output += `     🏅 ${fase}\n`;
                }
                
                output += "\n";
            });
        }

        output += "  ══════════════════════════════════════════════════════════════\n";
        output += `  🔄 Actualizado: ${new Date().toLocaleString('es-ES')}\n`;
        output += `  📊 Total partidos: ${totalMatches.length}\n`;
        output += `  📡 Fuente: FIFA API (actualización cada 30s)\n`;
        output += "  ══════════════════════════════════════════════════════════════\n";

        // Detectar si pide formato HTML
        const formato = req.query.format || 'text';
        
        if (formato === 'html') {
            res.send(`
                <!DOCTYPE html>
                <html>
                <head>
                    <meta charset="UTF-8">
                    <meta http-equiv="refresh" content="30">
                    <title>🏆 Mundial 2026</title>
                    <style>
                        * { margin: 0; padding: 0; box-sizing: border-box; }
                        body {
                            background: linear-gradient(135deg, #0a0a0a 0%, #1a1a2e 100%);
                            color: #00FFCC;
                            font-family: 'Courier New', monospace;
                            padding: 20px;
                            min-height: 100vh;
                            display: flex;
                            justify-content: center;
                            align-items: center;
                        }
                        .container {
                            background: rgba(0,0,0,0.85);
                            border: 2px solid #00FFCC;
                            border-radius: 15px;
                            padding: 30px;
                            max-width: 900px;
                            width: 100%;
                            box-shadow: 0 0 50px rgba(0,255,204,0.1);
                        }
                        pre {
                            font-family: 'Courier New', monospace;
                            color: #e0e0e0;
                            white-space: pre-wrap;
                            word-wrap: break-word;
                            font-size: 13px;
                            line-height: 1.6;
                        }
                        .title {
                            color: #FFD700;
                            font-size: 22px;
                            font-weight: bold;
                            text-align: center;
                            margin-bottom: 20px;
                        }
                        .live {
                            color: #FF4444;
                            animation: blink 1s infinite;
                        }
                        .pause {
                            color: #FFA500;
                        }
                        @keyframes blink {
                            0%, 100% { opacity: 1; }
                            50% { opacity: 0.3; }
                        }
                        .footer {
                            text-align: center;
                            color: #666;
                            font-size: 11px;
                            margin-top: 15px;
                            border-top: 1px solid #333;
                            padding-top: 15px;
                        }
                        .time-badge {
                            background: #FF4444;
                            color: white;
                            padding: 2px 8px;
                            border-radius: 10px;
                            font-size: 11px;
                            animation: blink 1s infinite;
                        }
                    </style>
                </head>
                <body>
                    <div class="container">
                        <pre>${output}</pre>
                        <div class="footer">
                            🔄 Auto-refresh cada 30 segundos | ⚽ FIFA World Cup 2026<br>
                            <span style="color: #888;">⏱️ Tiempo estimado basado en la hora del partido</span>
                        </div>
                    </div>
                </body>
                </html>
            `);
        } else {
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.send(output);
        }

    } catch (error) {
        console.error('❌ Error:', error.message);
        if (error.response) {
            console.error('📡 Respuesta API:', error.response.status, error.response.data);
        }
        res.status(500).send("❌ Error al obtener los datos de la API.\n" + error.message);
    }
});

// Ruta de inicio
app.get('/', (req, res) => {
    res.send(`
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="UTF-8">
            <title>🌍 API Mundial 2026</title>
            <style>
                body {
                    background: #0a0a0a;
                    color: #00FFCC;
                    font-family: Arial, sans-serif;
                    display: flex;
                    justify-content: center;
                    align-items: center;
                    height: 100vh;
                    margin: 0;
                }
                .container {
                    text-align: center;
                    padding: 40px;
                    border: 2px solid #00FFCC;
                    border-radius: 15px;
                    background: rgba(0,0,0,0.8);
                }
                h1 { color: #FFD700; font-size: 3em; }
                .endpoints { text-align: left; margin: 20px 0; }
                .endpoint { 
                    background: #1a1a1a; 
                    padding: 10px; 
                    margin: 10px 0;
                    border-radius: 5px;
                    border-left: 3px solid #00FFCC;
                }
                code { color: #FF6B6B; }
                .highlight { color: #4ECDC4; }
                .live-demo {
                    background: #1a1a1a;
                    padding: 20px;
                    border-radius: 10px;
                    margin: 20px 0;
                    border: 1px solid #FF4444;
                }
                .badge {
                    background: #FF4444;
                    color: white;
                    padding: 3px 10px;
                    border-radius: 15px;
                    font-size: 12px;
                    animation: blink 1s infinite;
                }
                @keyframes blink {
                    0%, 100% { opacity: 1; }
                    50% { opacity: 0.3; }
                }
            </style>
        </head>
        <body>
            <div class="container">
                <h1>⚽ MUNDIAL 2026 API</h1>
                <div class="live-demo">
                    <p style="color: #FF4444;">🔴 MONITOREO EN TIEMPO REAL</p>
                    <p style="color: #888; font-size: 12px;">
                        ⏱️ Minuto exacto · Entretiempo · Pausas · Marcadores<br>
                        <span class="badge">ACTUALIZACIÓN CADA 30s</span>
                    </p>
                </div>
                <div class="endpoints">
                    <div class="endpoint">
                        📡 <code>/mundial</code> - <span class="highlight">Ver partidos en texto plano</span>
                    </div>
                    <div class="endpoint">
                        🌐 <code>/mundial?format=html</code> - <span class="highlight">Versión HTML con auto-refresh</span>
                    </div>
                </div>
                <p style="color: #666; margin-top: 20px;">🚀 Servidor corriendo en tiempo real</p>
            </div>
        </body>
        </html>
    `);
});

app.listen(PORT, () => {
    console.log(`\n╔══════════════════════════════════════════════╗`);
    console.log(`║  🚀 Servidor Mundial 2026 corriendo        ║`);
    console.log(`╠══════════════════════════════════════════════╣`);
    console.log(`║  📡 http://localhost:${PORT}                 ║`);
    console.log(`║  🌐 http://localhost:${PORT}/mundial?format=html ║`);
    console.log(`║  ⏱️  Actualización cada 30 segundos        ║`);
    console.log(`║  ⏰  Tiempo estimado automático            ║`);
    console.log(`╚══════════════════════════════════════════════╝\n`);
});
