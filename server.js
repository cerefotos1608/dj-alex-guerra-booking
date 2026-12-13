const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3000;
const ARCHIVO_RESERVAS = path.join(__dirname, 'reservas.json');
const CLAVE_DJ = process.env.DJ_PIN || '1010';

app.use(express.json());
app.use(express.static(__dirname));

function leerReservas() {
    if (!fs.existsSync(ARCHIVO_RESERVAS)) {
        return [];
    }
    try {
        const data = fs.readFileSync(ARCHIVO_RESERVAS, 'utf8');
        return JSON.parse(data || '[]');
    } catch (err) {
        return [];
    }
}

function guardarReservas(lista) {
    fs.writeFileSync(ARCHIVO_RESERVAS, JSON.stringify(lista, null, 2), 'utf8');
}

function verificarClaveDJ(req, res, next) {
    const claveRecibida = req.headers['x-dj-pin'];
    if (!claveRecibida || claveRecibida !== CLAVE_DJ) {
        return res.status(401).json({ ok: false, mensaje: 'Clave del DJ incorrecta' });
    }
    next();
}

// Público: solo fechas ocupadas o pendientes para pintar el calendario del cliente
app.get('/disponibilidad', (req, res) => {
    const reservas = leerReservas();
    const fechas = reservas
        .filter(r => r.estado === 'aceptada' || r.estado === 'pendiente')
        .map(r => ({ fecha: r.fecha, estado: r.estado }));
    res.json(fechas);
});

// Público: crear nueva reserva (queda en 'pendiente')
app.post('/reservas', (req, res) => {
    const { evento, fecha, hora, lugar, cliente, telefono } = req.body;

    if (!evento || !fecha || !hora || !lugar || !cliente || !telefono) {
        return res.status(400).json({ ok: false, mensaje: 'Faltan datos de la reserva' });
    }

    const reservas = leerReservas();
    const yaOcupada = reservas.some(r => r.fecha === fecha && r.estado === 'aceptada');
    if (yaOcupada) {
        return res.status(409).json({ ok: false, mensaje: 'Esa fecha ya está ocupada' });
    }

    const nuevaReserva = {
        id: Date.now(),
        evento,
        fecha,
        hora,
        lugar,
        cliente,
        telefono,
        estado: 'pendiente',
        creadoEn: new Date().toISOString()
    };

    reservas.push(nuevaReserva);
    guardarReservas(reservas);

    console.log('✅ Nueva reserva recibida:', nuevaReserva);
    res.status(201).json({
        ok: true,
        mensaje: 'Reserva guardada correctamente',
        reserva: {
            id: nuevaReserva.id,
            evento: nuevaReserva.evento,
            fecha: nuevaReserva.fecha,
            hora: nuevaReserva.hora,
            lugar: nuevaReserva.lugar,
            estado: nuevaReserva.estado
        }
    });
});

// Privado (DJ): listar todas las reservas con datos del cliente
app.get('/dj/reservas', verificarClaveDJ, (req, res) => {
    res.json({ ok: true, reservas: leerReservas() });
});

// Privado (DJ): agregar manualmente una fecha bloqueada/reservada
app.post('/dj/reservas', verificarClaveDJ, (req, res) => {
    const { evento, fecha, hora, lugar, cliente, telefono, estado } = req.body;

    if (!fecha) {
        return res.status(400).json({ ok: false, mensaje: 'La fecha es obligatoria' });
    }

    const estadoFinal = ['aceptada', 'pendiente', 'cancelada'].includes(estado) ? estado : 'aceptada';
    const reservas = leerReservas();

    const nuevaReserva = {
        id: Date.now(),
        evento: (evento || '').trim() || 'Fecha bloqueada / Show directo',
        fecha,
        hora: (hora || '').trim() || 'Por definir',
        lugar: (lugar || '').trim() || 'Agenda DJ',
        cliente: (cliente || '').trim() || 'DJ Alex Guerra',
        telefono: (telefono || '').trim() || '-',
        estado: estadoFinal,
        creadoEn: new Date().toISOString()
    };

    reservas.push(nuevaReserva);
    guardarReservas(reservas);

    console.log('📌 Fecha agregada desde el panel del DJ:', nuevaReserva);
    res.status(201).json({ ok: true, reserva: nuevaReserva });
});

// Privado (DJ): aceptar o cancelar una reserva
app.patch('/dj/reservas/:id', verificarClaveDJ, (req, res) => {
    const idNum = Number(req.params.id);
    const { estado } = req.body;

    if (!['aceptada', 'cancelada', 'pendiente'].includes(estado)) {
        return res.status(400).json({ ok: false, mensaje: 'Estado no válido' });
    }

    const reservas = leerReservas();
    const index = reservas.findIndex(r => Number(r.id) === idNum);

    if (index === -1) {
        return res.status(404).json({ ok: false, mensaje: 'Reserva no encontrada' });
    }

    reservas[index].estado = estado;
    reservas[index].actualizadoEn = new Date().toISOString();
    guardarReservas(reservas);

    console.log(`🎧 Reserva ${idNum} marcada como ${estado}`);
    res.json({ ok: true, reserva: reservas[index] });
});

// Privado (DJ): eliminar definitivamente un registro de reserva/fecha
app.delete('/dj/reservas/:id', verificarClaveDJ, (req, res) => {
    const idNum = Number(req.params.id);
    const reservas = leerReservas();
    const filtradas = reservas.filter(r => Number(r.id) !== idNum);

    if (filtradas.length === reservas.length) {
        return res.status(404).json({ ok: false, mensaje: 'Reserva no encontrada' });
    }

    guardarReservas(filtradas);
    console.log(`🗑️ Reserva ${idNum} eliminada por el DJ`);
    res.json({ ok: true, mensaje: 'Reserva eliminada' });
});

app.listen(PORT, '0.0.0.0', () => {
    console.log(`🎧 Servidor DJ Alex Guerra activo en http://localhost:${PORT}`);
});