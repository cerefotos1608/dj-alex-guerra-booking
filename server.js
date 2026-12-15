const express = require('express');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const PORT = process.env.PORT || 3000;
const CLAVE_DJ = process.env.DJ_PIN || '1010';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.warn('⚠️ Faltan SUPABASE_URL o SUPABASE_KEY en las variables de entorno.');
}

const supabase = createClient(SUPABASE_URL || '', SUPABASE_KEY || '');

app.use(express.json());
app.use(express.static(__dirname));

function verificarClaveDJ(req, res, next) {
    const claveRecibida = req.headers['x-dj-pin'];
    if (!claveRecibida || claveRecibida !== CLAVE_DJ) {
        return res.status(401).json({ ok: false, mensaje: 'Clave del DJ incorrecta' });
    }
    next();
}

// Público: fechas aceptadas o pendientes para el calendario del cliente
app.get('/disponibilidad', async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('reservas')
            .select('fecha, estado')
            .in('estado', ['aceptada', 'pendiente']);

        if (error) throw error;
        res.json(data || []);
    } catch (err) {
        console.error('Error en /disponibilidad:', err.message);
        res.status(500).json({ ok: false, mensaje: 'Error consultando disponibilidad' });
    }
});

// Público: crear nueva reserva (queda en 'pendiente')
app.post('/reservas', async (req, res) => {
    try {
        const { evento, fecha, hora, lugar, cliente, telefono } = req.body;

        if (!evento || !fecha || !hora || !lugar || !cliente || !telefono) {
            return res.status(400).json({ ok: false, mensaje: 'Faltan datos de la reserva' });
        }

        const { data: ocupadas, error: errCheck } = await supabase
            .from('reservas')
            .select('id')
            .eq('fecha', fecha)
            .eq('estado', 'aceptada');

        if (errCheck) throw errCheck;
        if (ocupadas && ocupadas.length > 0) {
            return res.status(409).json({ ok: false, mensaje: 'Esa fecha ya está ocupada' });
        }

        const nuevaReserva = {
            evento,
            fecha,
            hora,
            lugar,
            cliente,
            telefono,
            estado: 'pendiente',
            creado_en: new Date().toISOString()
        };

        const { data, error } = await supabase
            .from('reservas')
            .insert([nuevaReserva])
            .select()
            .single();

        if (error) throw error;

        console.log('✅ Nueva reserva guardada en Supabase:', data);
        res.status(201).json({
            ok: true,
            mensaje: 'Reserva guardada correctamente',
            reserva: {
                id: data.id,
                evento: data.evento,
                fecha: data.fecha,
                hora: data.hora,
                lugar: data.lugar,
                estado: data.estado
            }
        });
    } catch (err) {
        console.error('Error en POST /reservas:', err.message);
        res.status(500).json({ ok: false, mensaje: 'Error guardando la reserva' });
    }
});

// Privado (DJ): listar todas las reservas
app.get('/dj/reservas', verificarClaveDJ, async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('reservas')
            .select('*')
            .order('id', { ascending: false });

        if (error) throw error;
        res.json({ ok: true, reservas: data || [] });
    } catch (err) {
        console.error('Error en GET /dj/reservas:', err.message);
        res.status(500).json({ ok: false, mensaje: 'Error cargando reservas' });
    }
});

// Privado (DJ): agregar manualmente fecha bloqueada/reservada
app.post('/dj/reservas', verificarClaveDJ, async (req, res) => {
    try {
        const { evento, fecha, hora, lugar, cliente, telefono, estado } = req.body;

        if (!fecha) {
            return res.status(400).json({ ok: false, mensaje: 'La fecha es obligatoria' });
        }

        const estadoFinal = ['aceptada', 'pendiente', 'cancelada'].includes(estado) ? estado : 'aceptada';

        const registro = {
            evento: (evento || '').trim() || 'Fecha bloqueada / Show directo',
            fecha,
            hora: (hora || '').trim() || 'Por definir',
            lugar: (lugar || '').trim() || 'Agenda DJ',
            cliente: (cliente || '').trim() || 'DJ Alex Guerra',
            telefono: (telefono || '').trim() || '-',
            estado: estadoFinal,
            creado_en: new Date().toISOString()
        };

        const { data, error } = await supabase
            .from('reservas')
            .insert([registro])
            .select()
            .single();

        if (error) throw error;

        console.log('📌 Fecha agregada en Supabase desde panel DJ:', data);
        res.status(201).json({ ok: true, reserva: data });
    } catch (err) {
        console.error('Error en POST /dj/reservas:', err.message);
        res.status(500).json({ ok: false, mensaje: 'Error agregando la fecha' });
    }
});

// Privado (DJ): aceptar o cancelar una reserva
app.patch('/dj/reservas/:id', verificarClaveDJ, async (req, res) => {
    try {
        const idNum = Number(req.params.id);
        const { estado } = req.body;

        if (!['aceptada', 'cancelada', 'pendiente'].includes(estado)) {
            return res.status(400).json({ ok: false, mensaje: 'Estado no válido' });
        }

        const { data, error } = await supabase
            .from('reservas')
            .update({
                estado,
                actualizado_en: new Date().toISOString()
            })
            .eq('id', idNum)
            .select()
            .single();

        if (error) throw error;
        if (!data) {
            return res.status(404).json({ ok: false, mensaje: 'Reserva no encontrada' });
        }

        console.log(`🎧 Reserva ${idNum} marcada como ${estado}`);
        res.json({ ok: true, reserva: data });
    } catch (err) {
        console.error('Error en PATCH /dj/reservas/:id:', err.message);
        res.status(500).json({ ok: false, mensaje: 'Error actualizando reserva' });
    }
});

// Privado (DJ): eliminar definitivamente un registro
app.delete('/dj/reservas/:id', verificarClaveDJ, async (req, res) => {
    try {
        const idNum = Number(req.params.id);

        const { data, error } = await supabase
            .from('reservas')
            .delete()
            .eq('id', idNum)
            .select();

        if (error) throw error;
        if (!data || data.length === 0) {
            return res.status(404).json({ ok: false, mensaje: 'Reserva no encontrada' });
        }

        console.log(`🗑️ Reserva ${idNum} eliminada de Supabase`);
        res.json({ ok: true, mensaje: 'Reserva eliminada' });
    } catch (err) {
        console.error('Error en DELETE /dj/reservas/:id:', err.message);
        res.status(500).json({ ok: false, mensaje: 'Error eliminando reserva' });
    }
});

app.listen(PORT, '0.0.0.0', () => {
    console.log(`🎧 Servidor DJ Alex Guerra activo en puerto ${PORT}`);
});
