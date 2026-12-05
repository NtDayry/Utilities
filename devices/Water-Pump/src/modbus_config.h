#pragma once

#include <Arduino.h>

// =============================================================================
// Feature Switches
// =============================================================================
// Set to 1 to simulate water level without physical sensor
#ifndef WATER_LEVEL_SIMULATION
#define WATER_LEVEL_SIMULATION 0
#endif

// Pressure transmitter (Slave 6) polling. 0 = not polled (pressure_sensor_ok stays
// false, LabelPressure shows "--.-- BAR", PID auto mode keeps the pumps stopped).
#ifndef PRESSURE_SENSOR_PRESENT
#define PRESSURE_SENSOR_PRESENT 0
#endif

// Set to 0 if water level sensor is not physically connected
#ifndef WATER_LEVEL_SENSOR_PRESENT
#define WATER_LEVEL_SENSOR_PRESENT 1
#endif

// Water meter sensor presence switch (ASW-1 ultrasonic water meter connected)
#ifndef WATER_METRER_SENSOR_PRESENT
#define WATER_METRER_SENSOR_PRESENT 1
#endif

#ifndef WATER_METER_SENSOR_PRESENT
#define WATER_METER_SENSOR_PRESENT WATER_METRER_SENSOR_PRESENT
#endif

// =============================================================================
// Modbus RTU Initial Default Values
// =============================================================================
#define DEFAULT_MODBUS_BAUD_RATE     9600
#define DEFAULT_MODBUS_CONFIG        SERIAL_8E1   // 9600 baud, 8 data bits, Even parity, 1 stop bit

// 1. Water Meter Sensor Defaults (ASW-1 ultrasonic water meter, Slave ID 1)
//    Protocol doc numbers registers from 1; the address on the wire is REG - 1.
//    32-bit values (LONG / IEEE754) arrive low word first (CDAB).
//    Main block: water-meter table REG1437..REG1465 (doc section 2.3)
#define DEFAULT_METER_SLAVE_ID       1
#define METER_BLOCK_FIRST_REG        1437
#define DEFAULT_METER_START_REG      (METER_BLOCK_FIRST_REG - 1)   // 1436 = 0x059C
#define DEFAULT_METER_REG_COUNT      29                            // REG1437..REG1465
#define DEFAULT_METER_POLL_MS        1000
// Bus parity: every slave is 9600 8E1 except the pressure transmitter (9600 8N1).
// The UART parity is switched only for the pressure transactions
// (uart_set_parity, no driver re-init) and restored to BUS_UART_PARITY after.
// A/B test switch: 0 = never touch the UART parity (whole bus stays 8E1,
// pressure transmitter will not answer); 1 = switch to 8N1 for the pressure poll.
#ifndef RS485_PER_DEVICE_PARITY
#define RS485_PER_DEVICE_PARITY      0   // whole bus 9600 8E1
#endif
#define BUS_UART_PARITY              UART_PARITY_EVEN      // must match SERIAL_8E1 used for Serial1
#define PRESSURE_UART_PARITY         UART_PARITY_DISABLE   // 8N1 for the pressure transmitter (Slave 6)
#define METER_RESPONSE_TIMEOUT_MS    800     // ultrasonic meter answers slower than the 250 ms default
#define METER_BUS_QUIET_MS           20      // bus must be silent this long before the next device
#define METER_BUS_QUIET_MAX_MS       400     // give up waiting for silence after this
#define COMM_FAIL_DEBOUNCE           5       // consecutive failures before a device is marked offline / shows error
#define COMM_STATS_PERIOD_MS         30000   // print per-device comm statistics this often

// Water-level plausibility check: the sensor can answer Modbus OK with a wrong value
// (e.g. jumps from 159 cm to 0). Rejected readings keep the last good value; a
// confirmed fault closes the refill valve in auto mode and raises the alarm output.
#define LEVEL_ZERO_IS_FAULT          1       // raw 0 = sensor fault (the tank never really reads 0.0 cm)
#define LEVEL_MAX_RATE_CM_PER_S      5.0f    // fastest real level change; faster jumps are rejected
#define LEVEL_NOISE_CM               10.0f   // jitter allowed on top of the rate limit
#define LEVEL_FAULT_CONFIRM_COUNT    3       // consecutive bad readings before the sensor is flagged faulty
#define LEVEL_RECOVER_COUNT          5       // consecutive valid, consistent readings to clear the fault
#define LEVEL_FAULT_ALARM_MS         10000   // fault/offline must last this long before the alarm output turns on
//    Period totals: REG0137..REG0148 (today / month / year, LONG + float fraction)
#define METER_TOTALS_FIRST_REG       137
#define METER_TOTALS_START_REG       (METER_TOTALS_FIRST_REG - 1)  // 136
#define METER_TOTALS_REG_COUNT       12
#define METER_TOTALS_EVERY_N_POLLS   10                            // ~every 10 s
//    Water temperature: REG0033..REG0036 (T1 supply, T2 return; IEEE754, degC)
#define METER_TEMP_FIRST_REG         33
#define METER_TEMP_START_REG         (METER_TEMP_FIRST_REG - 1)    // 32
#define METER_TEMP_REG_COUNT         4
//    Comm self-test register: REG0361 always reads 361.0 (float)
#define METER_SELFTEST_START_REG     360

// 2. RS485 IO Module Defaults (Slave ID 2)
#define DEFAULT_RS485_IO_SLAVE_ID    2
#define DEFAULT_RS485_IO_POLL_MS     500

// 3. Water Level Sensor Defaults (Slave ID 3)
#define DEFAULT_LEVEL_SLAVE_ID       3
#define DEFAULT_LEVEL_START_REG      0x0006
#define DEFAULT_LEVEL_REG_COUNT      1
#define DEFAULT_LEVEL_POLL_MS        1000

// 4. Inverter OMRON SYSDRIVE 3G3JZ (Pump 1: ID 4, Pump 2: ID 5)
#define DEFAULT_INVERTER_PUMP1_SLAVE_ID 4
#define DEFAULT_INVERTER_PUMP2_SLAVE_ID 5
#define DEFAULT_INVERTER_POLL_MS        250

// 5. Modbus Pressure Transmitter (Slave ID 6, Reg 4, 0-6.00 bar)
#define DEFAULT_PRESSURE_SLAVE_ID    6
#define DEFAULT_PRESSURE_START_REG   0x0004
#define DEFAULT_PRESSURE_POLL_MS     200

// =============================================================================
// Modbus RTU Runtime Configuration Variables
// =============================================================================
extern volatile uint32_t MODBUS_BAUD_RATE;

// Water-level sensor
extern volatile uint8_t MODBUS_SLAVE_ID;
extern volatile uint16_t MODBUS_START_REG;
extern volatile uint16_t MODBUS_REG_COUNT;
extern volatile uint32_t MODBUS_POLL_MS;

// RS485 IO module
extern const uint8_t RS485_IO_SLAVE_ID;
extern const uint32_t RS485_IO_POLL_MS;

// Water meter sensor
extern volatile uint8_t WATER_METER_SLAVE_ID;
extern volatile uint16_t WATER_METER_START_REG;
extern volatile uint16_t WATER_METER_REG_COUNT;
extern volatile uint32_t WATER_METER_POLL_MS;

// Inverter OMRON SYSDRIVE 3G3JZ
extern volatile uint8_t INVERTER_PUMP1_SLAVE_ID;
extern volatile uint8_t INVERTER_PUMP2_SLAVE_ID;

// Pressure sensor
extern volatile uint8_t PRESSURE_SLAVE_ID;
extern volatile uint16_t PRESSURE_START_REG;
