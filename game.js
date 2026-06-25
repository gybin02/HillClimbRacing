// Hill Climb Racing - HTML Edition
// Using Matter.js for physics

const { Engine, Render, Runner, Bodies, Body, Composite, Constraint, Events, Vector } = Matter;

// Game Configuration
const CONFIG = {
    terrain: {
        segmentWidth: 60,
        totalSegments: 350,
        baseHeight: 400,
        hillAmplitude: 100,
        hillFrequency: 0.012,
        roughness: 0.1
    },
    vehicle: {
        bodyWidth: 100,
        bodyHeight: 20,
        wheelRadius: 22,
        wheelFriction: 0.95,
        suspensionStiffness: 1,
        suspensionDamping: 0,
        maxSpeed: 10,
        torque: 0.025,
        brakeTorque: 0.03
    },
    game: {
        maxFuel: 100,
        fuelConsumption: 0.08,
        coinSpacing: 300,
        flipBonusCoins: 5,
        gravity: { x: 0, y: 2.5 }
    }
};

// Game State
let game = {
    engine: null,
    canvas: null,
    ctx: null,
    camera: { x: 0, y: 0 },
    vehicle: null,
    terrain: [],
    terrainBodies: [],
    coins: [],
    fuel: CONFIG.game.maxFuel,
    distance: 0,
    coinCount: 0,
    isRunning: false,
    gasPressed: false,
    brakePressed: false,
    totalRotation: 0,
    lastAngle: 0,
    flipCount: 0,
    isAirborne: false,
    bestDistance: 0
};

// Terrain Generation
function generateTerrain() {
    const points = [];
    const { segmentWidth, totalSegments, baseHeight, hillAmplitude, hillFrequency, roughness } = CONFIG.terrain;

    for (let i = 0; i <= totalSegments; i++) {
        const x = i * segmentWidth;
        // Smooth sine waves for gentle hills
        let y = baseHeight;
        y += Math.sin(i * hillFrequency * 2) * hillAmplitude * 0.5;
        y += Math.sin(i * hillFrequency * 5) * hillAmplitude * 0.2;
        y += Math.sin(i * hillFrequency * 9) * hillAmplitude * 0.1;

        // Make the start flat
        if (i < 8) {
            y = baseHeight;
        } else if (i < 15) {
            const t = (i - 8) / 7;
            y = baseHeight + (y - baseHeight) * t * t;
        }

        // Gradual difficulty increase
        const difficultyFactor = 1 + i * 0.001;
        y = baseHeight + (y - baseHeight) * difficultyFactor;

        points.push({ x, y });
    }

    // Smooth pass - average adjacent points to remove sharp transitions
    for (let pass = 0; pass < 2; pass++) {
        for (let i = 9; i < points.length - 1; i++) {
            points[i].y = points[i - 1].y * 0.25 + points[i].y * 0.5 + points[i + 1].y * 0.25;
        }
    }

    return points;
}

function createTerrainBodies(points) {
    const bodies = [];
    
    // Use thin segments positioned so their TOP edge aligns with terrain surface
    // Key trick: make segments long enough to overlap, and offset downward
    const thickness = 40;
    
    for (let i = 0; i < points.length - 1; i++) {
        const p1 = points[i];
        const p2 = points[i + 1];

        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const length = Math.sqrt(dx * dx + dy * dy);
        const angle = Math.atan2(dy, dx);

        // Position center of rectangle: midpoint shifted DOWN by half thickness
        // perpendicular to the surface
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        const offsetX = Math.sin(angle) * (thickness / 2);
        const offsetY = -Math.cos(angle) * (thickness / 2);
        // Wait - for a rectangle, when rotated, center should be at mid + perpendicular offset
        // Actually simpler: just offset straight down
        const body = Bodies.rectangle(midX, midY + thickness / 2, length + 2, thickness, {
            isStatic: true,
            angle: angle,
            friction: 0.8,
            restitution: 0,
            label: 'terrain'
        });

        bodies.push(body);
    }
    
    // Add a continuous flat "bedrock" layer underneath to fill gaps between rotated segments
    const totalWidth = points[points.length - 1].x - points[0].x;
    const bedrock = Bodies.rectangle(
        totalWidth / 2, 
        600, // well below terrain surface
        totalWidth + 200,
        400,
        { isStatic: true, friction: 0.8, restitution: 0, label: 'terrain' }
    );
    bodies.push(bedrock);
    
    console.log(`[TERRAIN] Created ${bodies.length} bodies (${bodies.length - 1} segments + bedrock)`);
    return bodies;
}

// Vehicle Creation
function createVehicle(x, surfaceY) {
    // surfaceY = the ground Y coordinate; vehicle builds upward from here
    const { bodyWidth, bodyHeight, wheelRadius, wheelFriction } = CONFIG.vehicle;

    // Wheels sit on the surface
    const wheelOffset = bodyWidth * 0.35;
    const wheelY = surfaceY - wheelRadius - 2; // slightly above ground

    const wheelLeft = Bodies.circle(x - wheelOffset, wheelY, wheelRadius, {
        friction: wheelFriction,
        restitution: 0,
        density: 0.004,
        label: 'wheel',
        frictionAir: 0.01
    });

    const wheelRight = Bodies.circle(x + wheelOffset, wheelY, wheelRadius, {
        friction: wheelFriction,
        restitution: 0,
        density: 0.004,
        label: 'wheel',
        frictionAir: 0.01
    });

    // Car body sits above wheels - HEAVY to resist tipping
    const bodyY = wheelY - wheelRadius - bodyHeight / 2;
    const carBody = Bodies.rectangle(x, bodyY, bodyWidth, bodyHeight, {
        friction: 0.5,
        restitution: 0,
        density: 0.008,
        label: 'carBody',
        chamfer: { radius: 5 },
        frictionAir: 0.02
    });

    // Suspension connects bottom of body to wheel centers
    const axleLeft = Constraint.create({
        bodyA: carBody,
        pointA: { x: -wheelOffset, y: bodyHeight / 2 },
        bodyB: wheelLeft,
        pointB: { x: 0, y: 0 },
        stiffness: 0.8,
        damping: 0.1,
        length: wheelRadius
    });

    const axleRight = Constraint.create({
        bodyA: carBody,
        pointA: { x: wheelOffset, y: bodyHeight / 2 },
        bodyB: wheelRight,
        pointB: { x: 0, y: 0 },
        stiffness: 0.8,
        damping: 0.1,
        length: wheelRadius
    });

    console.log(`[VEHICLE] surfaceY=${surfaceY} wheelY=${wheelY} bodyY=${bodyY}`);

    return {
        body: carBody,
        wheelLeft,
        wheelRight,
        constraints: [axleLeft, axleRight]
    };
}

// Coin Generation
function generateCoins(terrainPoints) {
    const coins = [];
    const spacing = CONFIG.game.coinSpacing;

    for (let i = 0; i < terrainPoints.length - 1; i++) {
        const p = terrainPoints[i];
        if (p.x > 200 && p.x % spacing < CONFIG.terrain.segmentWidth) {
            coins.push({
                x: p.x,
                y: p.y - 60 - Math.random() * 40,
                collected: false,
                radius: 15
            });
        }
    }
    return coins;
}

// Fuel Can Generation
function generateFuelCans(terrainPoints) {
    const cans = [];
    for (let i = 0; i < terrainPoints.length - 1; i++) {
        const p = terrainPoints[i];
        if (p.x > 500 && p.x % 800 < CONFIG.terrain.segmentWidth) {
            cans.push({
                x: p.x,
                y: p.y - 50,
                collected: false,
                radius: 18
            });
        }
    }
    return cans;
}

// Initialize Game
function initGame() {
    game.canvas = document.getElementById('gameCanvas');
    game.ctx = game.canvas.getContext('2d');
    resizeCanvas();

    // Create physics engine
    game.engine = Engine.create({
        gravity: CONFIG.game.gravity
    });

    // Generate terrain
    game.terrain = generateTerrain();
    game.terrainBodies = createTerrainBodies(game.terrain);
    Composite.add(game.engine.world, game.terrainBodies);

    // Create vehicle at start - pass terrain surface Y
    const startY = game.terrain[3].y;
    game.vehicle = createVehicle(150, startY);
    console.log('[INIT] Terrain surface Y:', startY);
    Composite.add(game.engine.world, [
        game.vehicle.body,
        game.vehicle.wheelLeft,
        game.vehicle.wheelRight,
        ...game.vehicle.constraints
    ]);

    // Generate collectibles
    game.coins = generateCoins(game.terrain);
    game.fuelCans = generateFuelCans(game.terrain);

    // Reset state
    game.fuel = CONFIG.game.maxFuel;
    game.distance = 0;
    game.coinCount = 0;
    game.totalRotation = 0;
    game.lastAngle = 0;
    game.flipCount = 0;
    game.isAirborne = false;

    // Collision detection for airborne check
    Events.on(game.engine, 'collisionStart', (event) => {
        event.pairs.forEach(pair => {
            const labels = [pair.bodyA.label, pair.bodyB.label];
            if (labels.includes('wheel') && labels.includes('terrain')) {
                if (game.isAirborne && Math.abs(game.totalRotation) >= Math.PI * 1.8) {
                    const flips = Math.floor(Math.abs(game.totalRotation) / (Math.PI * 2));
                    if (flips > 0) {
                        const bonus = flips * CONFIG.game.flipBonusCoins;
                        game.coinCount += bonus;
                        showFlipBonus(flips, bonus);
                    }
                }
                game.isAirborne = false;
                game.totalRotation = 0;
            }
        });
    });

    Events.on(game.engine, 'collisionEnd', (event) => {
        // Check if all wheels are off ground
        setTimeout(() => {
            const wheelBodies = [game.vehicle.wheelLeft, game.vehicle.wheelRight];
            let anyContact = false;
            const allBodies = Composite.allBodies(game.engine.world);

            for (const wheel of wheelBodies) {
                for (const body of allBodies) {
                    if (body.label === 'terrain') {
                        const collision = Matter.SAT.collides(wheel, body);
                        if (collision && collision.collided) {
                            anyContact = true;
                            break;
                        }
                    }
                }
                if (anyContact) break;
            }

            if (!anyContact) {
                game.isAirborne = true;
                game.totalRotation = 0;
                game.lastAngle = game.vehicle.body.angle;
            }
        }, 50);
    });
}

function resizeCanvas() {
    game.canvas.width = window.innerWidth;
    game.canvas.height = window.innerHeight;
}

// Game Controls
function setupControls() {
    const gasBtn = document.getElementById('gasBtn');
    const brakeBtn = document.getElementById('brakeBtn');

    // Touch controls
    gasBtn.addEventListener('touchstart', (e) => { e.preventDefault(); game.gasPressed = true; gasBtn.classList.add('active'); });
    gasBtn.addEventListener('touchend', (e) => { e.preventDefault(); game.gasPressed = false; gasBtn.classList.remove('active'); });
    brakeBtn.addEventListener('touchstart', (e) => { e.preventDefault(); game.brakePressed = true; brakeBtn.classList.add('active'); });
    brakeBtn.addEventListener('touchend', (e) => { e.preventDefault(); game.brakePressed = false; brakeBtn.classList.remove('active'); });

    // Mouse controls
    gasBtn.addEventListener('mousedown', () => { game.gasPressed = true; gasBtn.classList.add('active'); });
    gasBtn.addEventListener('mouseup', () => { game.gasPressed = false; gasBtn.classList.remove('active'); });
    gasBtn.addEventListener('mouseleave', () => { game.gasPressed = false; gasBtn.classList.remove('active'); });
    brakeBtn.addEventListener('mousedown', () => { game.brakePressed = true; brakeBtn.classList.add('active'); });
    brakeBtn.addEventListener('mouseup', () => { game.brakePressed = false; brakeBtn.classList.remove('active'); });
    brakeBtn.addEventListener('mouseleave', () => { game.brakePressed = false; brakeBtn.classList.remove('active'); });

    // Keyboard controls
    document.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'd') game.gasPressed = true;
        if (e.key === 'ArrowLeft' || e.key === 'a') game.brakePressed = true;
    });
    document.addEventListener('keyup', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'd') game.gasPressed = false;
        if (e.key === 'ArrowLeft' || e.key === 'a') game.brakePressed = false;
    });

    // Start button
    document.getElementById('startBtn').addEventListener('click', startGame);

    window.addEventListener('resize', resizeCanvas);
}

function startGame() {
    document.getElementById('overlay').classList.add('hidden');

    // Clear previous world
    if (game.engine) {
        Composite.clear(game.engine.world);
        Engine.clear(game.engine);
    }

    initGame();
    game.isRunning = true;
    gameLoop();
}

// Physics Update
function updatePhysics() {
    if (!game.isRunning) return;

    const { vehicle } = game;
    const { torque, maxSpeed, brakeTorque } = CONFIG.vehicle;

    // Apply gas/brake
    if (game.gasPressed && game.fuel > 0) {
        const currentSpeed = vehicle.body.velocity.x;
        const maxLinearSpeed = maxSpeed * CONFIG.vehicle.wheelRadius;
        // Gradual acceleration - less force at higher speeds
        const speedFactor = Math.max(0, 1 - currentSpeed / maxLinearSpeed);

        // Apply horizontal force to wheels (simulates traction)
        const forceMag = 0.0015 * speedFactor;
        Body.applyForce(vehicle.wheelRight, vehicle.wheelRight.position, { x: forceMag, y: 0 });
        Body.applyForce(vehicle.wheelLeft, vehicle.wheelLeft.position, { x: forceMag, y: 0 });

        // Spin wheels
        const wheelTorque = torque * speedFactor;
        Body.setAngularVelocity(vehicle.wheelRight, vehicle.wheelRight.angularVelocity + wheelTorque);
        Body.setAngularVelocity(vehicle.wheelLeft, vehicle.wheelLeft.angularVelocity + wheelTorque);

        game.fuel -= CONFIG.game.fuelConsumption;
    }

    if (game.brakePressed) {
        // Apply braking force opposite to movement
        const brakeForce = -0.002 * Math.sign(vehicle.body.velocity.x);
        Body.applyForce(vehicle.wheelRight, vehicle.wheelRight.position, { x: brakeForce, y: 0 });
        Body.applyForce(vehicle.wheelLeft, vehicle.wheelLeft.position, { x: brakeForce, y: 0 });
        // Slow wheels
        Body.setAngularVelocity(vehicle.wheelRight, vehicle.wheelRight.angularVelocity * 0.9);
        Body.setAngularVelocity(vehicle.wheelLeft, vehicle.wheelLeft.angularVelocity * 0.9);
    }

    // Angular damping on body - resist tipping
    const angVel = vehicle.body.angularVelocity;
    Body.setAngularVelocity(vehicle.body, angVel * 0.95);

    // Track rotation for flips
    if (game.isAirborne) {
        const angleDiff = vehicle.body.angle - game.lastAngle;
        game.totalRotation += angleDiff;
        game.lastAngle = vehicle.body.angle;
    }

    // Update distance
    game.distance = Math.max(game.distance, Math.floor((vehicle.body.position.x - 150) / 50));

    // Check coin collection
    const carPos = vehicle.body.position;
    game.coins.forEach(coin => {
        if (!coin.collected) {
            const dx = carPos.x - coin.x;
            const dy = carPos.y - coin.y;
            if (Math.sqrt(dx * dx + dy * dy) < coin.radius + 30) {
                coin.collected = true;
                game.coinCount++;
            }
        }
    });

    // Check fuel can collection
    if (game.fuelCans) {
        game.fuelCans.forEach(can => {
            if (!can.collected) {
                const dx = carPos.x - can.x;
                const dy = carPos.y - can.y;
                if (Math.sqrt(dx * dx + dy * dy) < can.radius + 30) {
                    can.collected = true;
                    game.fuel = Math.min(CONFIG.game.maxFuel, game.fuel + 30);
                }
            }
        });
    }

    // Check game over conditions
    // Normalize angle to [0, 2π)
    let bodyAngle = vehicle.body.angle % (Math.PI * 2);
    if (bodyAngle < 0) bodyAngle += Math.PI * 2;
    // Car is flipped if angle is between 90° and 270° (upside down range)
    const isFlipped = bodyAngle > Math.PI * 0.5 && bodyAngle < Math.PI * 1.5;

    // Check if car body is touching ground (head contact)
    let bodyTouchingGround = false;
    const allBodies = Composite.allBodies(game.engine.world);
    for (const body of allBodies) {
        if (body.label === 'terrain') {
            const collision = Matter.SAT.collides(vehicle.body, body);
            if (collision && collision.collided) {
                bodyTouchingGround = true;
                break;
            }
        }
    }

    if (game.fuel <= 0 || (isFlipped && bodyTouchingGround)) {
        gameOver();
    }

    // Update engine
    Engine.update(game.engine, 1000 / 60);
}

// Camera
function updateCamera() {
    const target = game.vehicle.body.position;
    const canvasW = game.canvas.width;
    const canvasH = game.canvas.height;

    // Smooth camera follow
    const targetX = target.x - canvasW * 0.3;
    const targetY = target.y - canvasH * 0.5;

    game.camera.x += (targetX - game.camera.x) * 0.08;
    game.camera.y += (targetY - game.camera.y) * 0.05;
}

// Rendering
function render() {
    const { ctx, canvas, camera } = game;
    const w = canvas.width;
    const h = canvas.height;

    // Clear
    ctx.clearRect(0, 0, w, h);

    // Sky gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0, '#4A90D9');
    skyGrad.addColorStop(0.7, '#87CEEB');
    skyGrad.addColorStop(1, '#B0E0E6');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // Background mountains (parallax)
    drawBackground(ctx, w, h);

    ctx.save();
    ctx.translate(-camera.x, -camera.y);

    // Draw terrain
    drawTerrain(ctx);

    // Draw fuel cans
    drawFuelCans(ctx);

    // Draw coins
    drawCoins(ctx);

    // Draw vehicle
    drawVehicle(ctx);

    ctx.restore();

    // Update HUD
    updateHUD();
}

function drawBackground(ctx, w, h) {
    // Distant mountains
    ctx.fillStyle = '#6B8E7B';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.6);
    for (let x = 0; x <= w; x += 60) {
        const offsetX = (x + game.camera.x * 0.1) * 0.01;
        const y = h * 0.6 - Math.sin(offsetX) * 40 - Math.sin(offsetX * 2.3) * 20;
        ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    // Mid mountains
    ctx.fillStyle = '#4A7A5E';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.7);
    for (let x = 0; x <= w; x += 40) {
        const offsetX = (x + game.camera.x * 0.2) * 0.015;
        const y = h * 0.7 - Math.sin(offsetX) * 30 - Math.sin(offsetX * 1.7) * 15;
        ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();
}

function drawTerrain(ctx) {
    const { terrain, camera, canvas } = game;
    const viewLeft = camera.x - 100;
    const viewRight = camera.x + canvas.width + 100;

    // Find visible range
    const segW = CONFIG.terrain.segmentWidth;
    const startIdx = Math.max(0, Math.floor(viewLeft / segW));
    const endIdx = Math.min(terrain.length - 1, Math.ceil(viewRight / segW));

    // Draw filled terrain
    ctx.beginPath();
    ctx.moveTo(terrain[startIdx].x, terrain[startIdx].y);

    for (let i = startIdx; i <= endIdx; i++) {
        ctx.lineTo(terrain[i].x, terrain[i].y);
    }

    ctx.lineTo(terrain[endIdx].x, terrain[endIdx].y + 500);
    ctx.lineTo(terrain[startIdx].x, terrain[startIdx].y + 500);
    ctx.closePath();

    // Terrain gradient
    const terrainGrad = ctx.createLinearGradient(0, 200, 0, 800);
    terrainGrad.addColorStop(0, '#4CAF50');
    terrainGrad.addColorStop(0.1, '#388E3C');
    terrainGrad.addColorStop(0.4, '#5D4037');
    terrainGrad.addColorStop(1, '#3E2723');
    ctx.fillStyle = terrainGrad;
    ctx.fill();

    // Terrain surface line
    ctx.beginPath();
    ctx.moveTo(terrain[startIdx].x, terrain[startIdx].y);
    for (let i = startIdx; i <= endIdx; i++) {
        ctx.lineTo(terrain[i].x, terrain[i].y);
    }
    ctx.strokeStyle = '#2E7D32';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Grass tufts
    ctx.strokeStyle = '#66BB6A';
    ctx.lineWidth = 2;
    for (let i = startIdx; i <= endIdx; i += 2) {
        const p = terrain[i];
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - 3, p.y - 8);
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + 3, p.y - 10);
        ctx.stroke();
    }
}

function drawCoins(ctx) {
    const { coins, camera, canvas } = game;
    const viewLeft = camera.x - 50;
    const viewRight = camera.x + canvas.width + 50;

    coins.forEach(coin => {
        if (coin.collected || coin.x < viewLeft || coin.x > viewRight) return;

        // Coin glow
        ctx.shadowColor = '#FFD700';
        ctx.shadowBlur = 10;

        // Draw coin
        ctx.beginPath();
        ctx.arc(coin.x, coin.y, coin.radius, 0, Math.PI * 2);
        ctx.fillStyle = '#FFD700';
        ctx.fill();
        ctx.strokeStyle = '#FFA000';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Dollar sign
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#FF8F00';
        ctx.font = 'bold 14px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('$', coin.x, coin.y);
    });
    ctx.shadowBlur = 0;
}

function drawFuelCans(ctx) {
    if (!game.fuelCans) return;
    const { fuelCans, camera, canvas } = game;
    const viewLeft = camera.x - 50;
    const viewRight = camera.x + canvas.width + 50;

    fuelCans.forEach(can => {
        if (can.collected || can.x < viewLeft || can.x > viewRight) return;

        // Fuel can
        ctx.fillStyle = '#F44336';
        ctx.fillRect(can.x - 10, can.y - 14, 20, 28);
        ctx.fillStyle = '#FFEB3B';
        ctx.font = 'bold 12px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('F', can.x, can.y);

        // Can handle
        ctx.strokeStyle = '#B71C1C';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(can.x - 4, can.y - 14);
        ctx.lineTo(can.x - 4, can.y - 20);
        ctx.lineTo(can.x + 4, can.y - 20);
        ctx.lineTo(can.x + 4, can.y - 14);
        ctx.stroke();
    });
}

function drawVehicle(ctx) {
    const { vehicle } = game;
    const body = vehicle.body;
    const wl = vehicle.wheelLeft;
    const wr = vehicle.wheelRight;

    // Draw wheels
    [wl, wr].forEach(wheel => {
        ctx.save();
        ctx.translate(wheel.position.x, wheel.position.y);
        ctx.rotate(wheel.angle);

        // Tire
        ctx.beginPath();
        ctx.arc(0, 0, CONFIG.vehicle.wheelRadius, 0, Math.PI * 2);
        ctx.fillStyle = '#333';
        ctx.fill();
        ctx.strokeStyle = '#222';
        ctx.lineWidth = 3;
        ctx.stroke();

        // Rim
        ctx.beginPath();
        ctx.arc(0, 0, CONFIG.vehicle.wheelRadius * 0.5, 0, Math.PI * 2);
        ctx.fillStyle = '#999';
        ctx.fill();

        // Spokes
        ctx.strokeStyle = '#777';
        ctx.lineWidth = 2;
        for (let i = 0; i < 4; i++) {
            const angle = (i / 4) * Math.PI * 2;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(Math.cos(angle) * CONFIG.vehicle.wheelRadius * 0.7, Math.sin(angle) * CONFIG.vehicle.wheelRadius * 0.7);
            ctx.stroke();
        }

        ctx.restore();
    });

    // Draw car body
    ctx.save();
    ctx.translate(body.position.x, body.position.y);
    ctx.rotate(body.angle);

    const bw = CONFIG.vehicle.bodyWidth;
    const bh = CONFIG.vehicle.bodyHeight;

    // Car body shape
    ctx.beginPath();
    ctx.moveTo(-bw / 2, bh / 2);
    ctx.lineTo(-bw / 2, -bh / 2);
    ctx.lineTo(-bw / 4, -bh);
    ctx.lineTo(bw / 4, -bh);
    ctx.lineTo(bw / 2, -bh / 2);
    ctx.lineTo(bw / 2, bh / 2);
    ctx.closePath();

    // Body color
    const bodyGrad = ctx.createLinearGradient(0, -bh, 0, bh);
    bodyGrad.addColorStop(0, '#E53935');
    bodyGrad.addColorStop(1, '#B71C1C');
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    ctx.strokeStyle = '#880E4F';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Windshield
    ctx.beginPath();
    ctx.moveTo(-bw / 6, -bh * 0.9);
    ctx.lineTo(bw / 6, -bh * 0.9);
    ctx.lineTo(bw / 5, -bh / 2);
    ctx.lineTo(-bw / 5, -bh / 2);
    ctx.closePath();
    ctx.fillStyle = 'rgba(100, 200, 255, 0.7)';
    ctx.fill();

    // Driver head
    ctx.beginPath();
    ctx.arc(0, -bh * 0.7, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#FFCC80';
    ctx.fill();

    // Helmet
    ctx.beginPath();
    ctx.arc(0, -bh * 0.75, 9, Math.PI, 0);
    ctx.fillStyle = '#FFF';
    ctx.fill();

    ctx.restore();
}

function updateHUD() {
    document.getElementById('distanceDisplay').textContent = `📏 ${game.distance} m`;
    document.getElementById('coinDisplay').textContent = `🪙 ${game.coinCount}`;

    const fuelPercent = Math.max(0, (game.fuel / CONFIG.game.maxFuel) * 100);
    document.getElementById('fuelFill').style.width = fuelPercent + '%';
}

function showFlipBonus(flips, bonus) {
    const el = document.getElementById('flipBonus');
    el.textContent = `🔄 ${flips}x Flip! +${bonus} 🪙`;
    el.style.opacity = 1;
    el.style.transition = 'none';
    el.style.transform = 'translate(-50%, -50%) scale(1.2)';

    setTimeout(() => {
        el.style.transition = 'opacity 1s, transform 1s';
        el.style.opacity = 0;
        el.style.transform = 'translate(-50%, -70%) scale(0.8)';
    }, 100);
}

function gameOver() {
    game.isRunning = false;
    game.bestDistance = Math.max(game.bestDistance, game.distance);

    const overlay = document.getElementById('overlay');
    overlay.classList.remove('hidden');
    overlay.querySelector('h1').textContent = '💥 Game Over';
    overlay.querySelector('h2').textContent = game.fuel <= 0 ? '燃料耗尽！' : '车辆翻覆！';

    document.getElementById('gameStats').innerHTML = `
        距离: ${game.distance} m<br>
        金币: ${game.coinCount} 🪙<br>
        最佳: ${game.bestDistance} m
    `;
    document.getElementById('startBtn').textContent = '再来一次';
}

// Game Loop
let frameCount = 0;
function gameLoop() {
    if (!game.isRunning) return;

    updatePhysics();
    updateCamera();
    render();

    // Debug logging - first 120 frames
    frameCount++;
    if (frameCount <= 120 && frameCount % 20 === 0) {
        const body = game.vehicle.body;
        const wl = game.vehicle.wheelLeft;
        const wr = game.vehicle.wheelRight;
        console.log(`[Frame ${frameCount}]`,
            `Body: pos(${body.position.x.toFixed(1)}, ${body.position.y.toFixed(1)}) vel(${body.velocity.x.toFixed(2)}, ${body.velocity.y.toFixed(2)}) angle=${body.angle.toFixed(3)}`,
            `WL: pos(${wl.position.x.toFixed(1)}, ${wl.position.y.toFixed(1)}) vel(${wl.velocity.y.toFixed(2)})`,
            `WR: pos(${wr.position.x.toFixed(1)}, ${wr.position.y.toFixed(1)}) vel(${wr.velocity.y.toFixed(2)})`
        );
    }

    requestAnimationFrame(gameLoop);
}

// Initialize
setupControls();
window.addEventListener('load', () => {
    resizeCanvas();
});
