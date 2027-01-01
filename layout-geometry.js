// =============================================================
// 鉄道模型レイアウトジェネレータ - 幾何・座標計算
// バージョン: VER-LAYOUT-GEO-G7
// =============================================================
console.log("幾何・座標計算（JS）が読み込まれました: VER-LAYOUT-GEO-G7");

/**
 * 円弧の90度刻み極値（真右・真下・真左・真上）が含まれているかを判定し、バウンディングボックスを更新する共通関数
 */
function checkArcCardinalBounds(cX, cY, rOut, rIn, startDeg, arcAngle, updateBounds) {
    const ccwDistance = (fromDeg, toDeg) => ((toDeg - fromDeg) % 360 + 360) % 360;

    [0, 90, 180, 270].forEach(cardinal => {
        let contains = arcAngle >= 0 
            ? ccwDistance(startDeg, cardinal) <= arcAngle 
            : ccwDistance(cardinal, startDeg) <= -arcAngle;

        if (contains) {
            const rad = (cardinal * Math.PI) / 180;
            const pxOut = cX + rOut * Math.cos(rad);
            const pyOut = cY + rOut * Math.sin(rad);
            updateBounds(pxOut, pyOut);

            if (rIn > 0) {
                const pxIn = cX + rIn * Math.cos(rad);
                const pyIn = cY + rIn * Math.sin(rad);
                updateBounds(pxIn, pyIn);
            }
        }
    });
}

// レールの汎用描画データを生成する関数
function generateGenericRailData(catalogItem, options = {}) {
    const basePaths = [];
    const railPaths = [];
    const textDataList = [];

    if (!catalogItem || !catalogItem.shapes) {
        throw new Error("no catalogItem shapes defined.");
    }

    // --- 可変レールの長さを動的決定 ---
    let effectiveCatalogItem = catalogItem;
    if (catalogItem.dynamicType === "variable-straight") {
        let currentLength = catalogItem.defaultLength;
        if (typeof options.length === 'number') {
            currentLength = options.length;
        } else if (options.partOptions && typeof options.partOptions.length === 'number') {
            currentLength = options.partOptions.length;
        }
        
        // 範囲内にクランプ
        const minL = catalogItem.minLength || currentLength;
        const maxL = catalogItem.maxLength || currentLength;
        currentLength = Math.max(minL, Math.min(maxL, currentLength));

        // 描画用に shapes の length のみを動的変更
        effectiveCatalogItem = JSON.parse(JSON.stringify(catalogItem));
        if (Array.isArray(effectiveCatalogItem.shapes)) {
            effectiveCatalogItem.shapes.forEach(shape => {
                if (shape.type === "line") {
                    shape.length = currentLength;
                }
            });
        }
    }

    const sys = effectiveCatalogItem.systemId ? railCatalog.systems[effectiveCatalogItem.systemId] : null;

    const defaultBallastWidth = (typeof effectiveCatalogItem.ballastWidth === 'number')
        ? effectiveCatalogItem.ballastWidth
        : sys.ballastWidth;

    // 表示テキスト（label 優先、無ければ name）
    const displayText = (effectiveCatalogItem.label || effectiveCatalogItem.name) ? (effectiveCatalogItem.label || effectiveCatalogItem.name) : "";

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    let hasRenderedText = false;

    function updateBounds(x, y) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
    }

    effectiveCatalogItem.shapes.forEach((shape, sIdx) => {
        // --- shape 個別の ballastWidth 判定 (指定があれば優先、無ければ既定値) ---
        const shapeBallastWidth = (typeof shape.ballastWidth === 'number') ? shape.ballastWidth : defaultBallastWidth;
        const halfW = shapeBallastWidth / 2;

        // --- shape 個別の gauge 判定 ---
        const effectiveGauge = (typeof shape.gauge === 'number') ? shape.gauge : (sys ? sys.gauge : null);
        const shouldRenderRails = (typeof effectiveGauge === 'number' && effectiveGauge > 0);
        const shouldRenderSingleCenterLine = (typeof effectiveGauge === 'number' && effectiveGauge === 0);
        const halfGauge = shouldRenderRails ? effectiveGauge / 2 : 0;

        if (shape.type === "polygon" && Array.isArray(shape.points) && shape.points.length > 0) {
            let polyPath = "";
            shape.points.forEach((pt, idx) => {
                polyPath += (idx === 0 ? `M ${pt.x} ${pt.y}` : ` L ${pt.x} ${pt.y}`);
                updateBounds(pt.x, pt.y);
            });
            polyPath += " Z";
            
            if (shapeBallastWidth > 0) {
                basePaths.push(polyPath);
            }
        }
        else if (shape.type === "path" && shape.pathData) {
            if (shapeBallastWidth > 0) {
                basePaths.push(shape.pathData);
            }

            const commandRegex = /([a-zA-Z])([^a-zA-Z]*)/g;
            let match;
            let currentX = 0, currentY = 0;

            while ((match = commandRegex.exec(shape.pathData)) !== null) {
                const cmd = match[1];
                const isRel = (cmd === cmd.toLowerCase());
                const upperCmd = cmd.toUpperCase();
                const args = match[2].trim().split(/[\s,]+/).map(parseFloat).filter(n => !isNaN(n));
                
                if (args.length === 0) continue;

                if (upperCmd === 'M' || upperCmd === 'L') {
                    for (let i = 0; i < args.length - 1; i += 2) {
                        const x = isRel ? currentX + args[i] : args[i];
                        const y = isRel ? currentY + args[i + 1] : args[i + 1];
                        updateBounds(x, y);
                        currentX = x;
                        currentY = y;
                    }
                } else if (upperCmd === 'A' && args.length >= 7) {
                    for (let i = 0; i <= args.length - 7; i += 7) {
                        const rx = args[i];
                        const ry = args[i + 1];
                        const largeArcFlag = args[i + 3];
                        const sweepFlag = args[i + 4];
                        const endX = isRel ? currentX + args[i + 5] : args[i + 5];
                        const endY = isRel ? currentY + args[i + 6] : args[i + 6];

                        updateBounds(endX, endY);

                        const startX = currentX;
                        const startY = currentY;
                        const mx = (startX + endX) / 2;
                        const my = (startY + endY) / 2;
                        const dx = (startX - endX) / 2;
                        const dy = (startY - endY) / 2;

                        const dSq = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);

                        if (dSq < 1 && rx > 0 && ry > 0) {
                            const factor = Math.sqrt(Math.max(0, 1 / dSq - 1)) * (largeArcFlag === sweepFlag ? 1 : -1);
                            const cx = mx + factor * (-dy * (rx / ry));
                            const cy = my + factor * (dx * (ry / rx));

                            const startRad = Math.atan2(startY - cy, startX - cx);
                            const endRad = Math.atan2(endY - cy, endX - cx);

                            let startDeg = (startRad * 180) / Math.PI;
                            let endDeg = (endRad * 180) / Math.PI;

                            let diff = endDeg - startDeg;
                            if (sweepFlag === 1) {
                                while (diff < 0) diff += 360;
                                while (diff >= 360) diff -= 360;
                            } else {
                                while (diff > 0) diff -= 360;
                                while (diff <= -360) diff += 360;
                            }
                            let arcAngle = diff;

                            checkArcCardinalBounds(cx, cy, rx, 0, startDeg, arcAngle, updateBounds);
                        }
                        currentX = endX;
                        currentY = endY;
                    }
                }
            }
        }
        else if (shape.type === "polyline" && Array.isArray(shape.points) && shape.points.length > 1) {
            const offsetPoints = distance => shape.points.map((point, index) => {
                const previous = shape.points[Math.max(0, index - 1)];
                const next = shape.points[Math.min(shape.points.length - 1, index + 1)];
                const dx = next.x - previous.x;
                const dy = next.y - previous.y;
                const length = Math.hypot(dx, dy) || 1;
                return {
                    x: point.x - dy / length * distance,
                    y: point.y + dx / length * distance
                };
            });
            const toPath = points => points
                .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
                .join(' ');
            const centerPoints = shape.points;

            if (shapeBallastWidth > 0) {
                const leftPoints = offsetPoints(halfW);
                const rightPoints = offsetPoints(-halfW).reverse();
                const outline = [...leftPoints, ...rightPoints];
                basePaths.push(`${toPath(outline)} Z`);
                outline.forEach(point => updateBounds(point.x, point.y));
            } else {
                centerPoints.forEach(point => updateBounds(point.x, point.y));
            }

            if (shouldRenderRails) {
                railPaths.push(toPath(offsetPoints(-halfGauge)));
                railPaths.push(toPath(offsetPoints(halfGauge)));
            } else if (shouldRenderSingleCenterLine) {
                railPaths.push(toPath(centerPoints));
            }
        }
        else if (shape.type === "line") {
            const len = shape.length;
            const shapeAngle = shape.angle || 0;
            const rad = (shapeAngle * Math.PI) / 180;
            const cos = Math.cos(rad);
            const sin = Math.sin(rad);

            const offX = shape.offsetX || 0;
            const offY = shape.offsetY || 0;

            const trans = (lx, ly) => ({
                x: offX + (lx * cos - ly * sin),
                y: offY + (lx * sin + ly * cos)
            });

            // 道床幅が0より大きい場合のみ外形面(basePaths)を描画
            if (shapeBallastWidth > 0) {
                const x1_loc = -len / 2, y1_loc = -halfW;
                const x2_loc =  len / 2, y2_loc = -halfW;
                const x3_loc =  len / 2, y3_loc =  halfW;
                const x4_loc = -len / 2, y4_loc =  halfW;

                const p1 = trans(x1_loc, y1_loc);
                const p2 = trans(x2_loc, y2_loc);
                const p3 = trans(x3_loc, y3_loc);
                const p4 = trans(x4_loc, y4_loc);

                basePaths.push(`M ${p1.x} ${p1.y} L ${p2.x} ${p2.y} L ${p3.x} ${p3.y} L ${p4.x} ${p4.y} Z`);
                
                updateBounds(p1.x, p1.y); updateBounds(p2.x, p2.y);
                updateBounds(p3.x, p3.y); updateBounds(p4.x, p4.y);
            } else {
                // ballastWidth === 0 の場合は線分端点のみでバウンディングボックス計算
                const pStart = trans(-len / 2, 0);
                const pEnd   = trans( len / 2, 0);
                updateBounds(pStart.x, pStart.y);
                updateBounds(pEnd.x, pEnd.y);
            }

            if (shouldRenderRails) {
                const r1_start = trans(-len / 2, -halfGauge);
                const r1_end   = trans( len / 2, -halfGauge);
                const r2_start = trans(-len / 2,  halfGauge);
                const r2_end   = trans( len / 2,  halfGauge);

                railPaths.push(`M ${r1_start.x} ${r1_start.y} L ${r1_end.x} ${r1_end.y}`);
                railPaths.push(`M ${r2_start.x} ${r2_start.y} L ${r2_end.x} ${r2_end.y}`);
            } else if (shouldRenderSingleCenterLine) {
                const c_start = trans(-len / 2, 0);
                const c_end   = trans( len / 2, 0);
                railPaths.push(`M ${c_start.x} ${c_start.y} L ${c_end.x} ${c_end.y}`);
            }

            if (displayText && !hasRenderedText) {
                textDataList.push({
                    text: displayText,
                    x: offX,
                    y: offY,
                    baseAngle: shapeAngle,
                    shapeType: 'line'
                });
                hasRenderedText = true;
            }
        }
        else if (shape.type === "arc") {
            const r = shape.radius;
            const startDeg = shape.startAngle;
            const arcAngle = shape.arcAngle;
            const endDeg = startDeg + arcAngle;
            const startRad = (startDeg * Math.PI) / 180;
            const endRad = (endDeg * Math.PI) / 180;
            
            const cX = shape.centerX || 0;
            const cY = shape.centerY || 0;

            const largeArcFlag = Math.abs(arcAngle) >= 180 ? 1 : 0;
            const sweepOut = arcAngle >= 0 ? 1 : 0;
            const sweepIn  = arcAngle >= 0 ? 1 : 0;

            // 道床幅が0より大きい場合のみ外形面(basePaths)を描画
            if (shapeBallastWidth > 0) {
                const rOut = r + halfW;
                const rIn = Math.max(0, r - halfW);

                const x1 = cX + rOut * Math.cos(startRad);
                const y1 = cY + rOut * Math.sin(startRad);
                const x2 = cX + rOut * Math.cos(endRad);
                const y2 = cY + rOut * Math.sin(endRad);
                const x3 = cX + rIn  * Math.cos(endRad);
                const y3 = cY + rIn  * Math.sin(endRad);
                const x4 = cX + rIn  * Math.cos(startRad);
                const y4 = cY + rIn  * Math.sin(startRad);

                basePaths.push(`M ${x1} ${y1} A ${rOut} ${rOut} 0 ${largeArcFlag} ${sweepOut} ${x2} ${y2} L ${x3} ${y3} A ${rIn} ${rIn} 0 ${largeArcFlag} ${1 - sweepIn} ${x4} ${y4} Z`);
                
                updateBounds(x1, y1); updateBounds(x2, y2);
                updateBounds(x3, y3); updateBounds(x4, y4);

                checkArcCardinalBounds(cX, cY, rOut, rIn, startDeg, arcAngle, updateBounds);
            } else {
                // ballastWidth === 0 の場合はガイド線中心円弧のみでバウンディングボックス計算
                const x1 = cX + r * Math.cos(startRad);
                const y1 = cY + r * Math.sin(startRad);
                const x2 = cX + r * Math.cos(endRad);
                const y2 = cY + r * Math.sin(endRad);
                updateBounds(x1, y1);
                updateBounds(x2, y2);
                checkArcCardinalBounds(cX, cY, r, r, startDeg, arcAngle, updateBounds);
            }

            if (shouldRenderRails) {
                const rRailIn = r - halfGauge;
                const rRailOut = r + halfGauge;

                const rx1 = cX + rRailOut * Math.cos(startRad);
                const ry1 = cY + rRailOut * Math.sin(startRad);
                const rx2 = cX + rRailOut * Math.cos(endRad);
                const ry2 = cY + rRailOut * Math.sin(endRad);

                const rx3 = cX + rRailIn * Math.cos(startRad);
                const ry3 = cY + rRailIn * Math.sin(startRad);
                const rx4 = cX + rRailIn * Math.cos(endRad);
                const ry4 = cY + rRailIn * Math.sin(endRad);

                railPaths.push(`M ${rx1} ${ry1} A ${rRailOut} ${rRailOut} 0 ${largeArcFlag} ${sweepOut} ${rx2} ${ry2}`);
                railPaths.push(`M ${rx3} ${ry3} A ${rRailIn} ${rRailIn} 0 ${largeArcFlag} ${sweepOut} ${rx4} ${ry4}`);
            } else if (shouldRenderSingleCenterLine) {
                const rx1 = cX + r * Math.cos(startRad);
                const ry1 = cY + r * Math.sin(startRad);
                const rx2 = cX + r * Math.cos(endRad);
                const ry2 = cY + r * Math.sin(endRad);

                railPaths.push(`M ${rx1} ${ry1} A ${r} ${r} 0 ${largeArcFlag} ${sweepOut} ${rx2} ${ry2}`);
            }

            if (displayText && !hasRenderedText) {
                const midDeg = startDeg + arcAngle / 2;
                const midRad = (midDeg * Math.PI) / 180;
                const textX = cX + r * Math.cos(midRad);
                const textY = cY + r * Math.sin(midRad);

                const rawAngle = midDeg + (arcAngle >= 0 ? 90 : -90);

                textDataList.push({
                    text: displayText,
                    x: textX,
                    y: textY,
                    baseAngle: rawAngle,
                    shapeType: 'arc',
                    midDeg: midDeg
                });
                hasRenderedText = true;
            }
        }
        else if (shape.type === "rect") {
            const w = shape.width || 0;
            const h = shape.height || 0;
            const offX = shape.offsetX || 0;
            const offY = shape.offsetY || 0;
            const shapeAngle = shape.angle || 0;

            const x1_loc = -w / 2, y1_loc = -h / 2;
            const x2_loc =  w / 2, y2_loc = -h / 2;
            const x3_loc =  w / 2, y3_loc =  h / 2;
            const x4_loc = -w / 2, y4_loc =  h / 2;

            const rad = (shapeAngle * Math.PI) / 180;
            const cos = Math.cos(rad);
            const sin = Math.sin(rad);

            const trans = (lx, ly) => ({
                x: offX + (lx * cos - ly * sin),
                y: offY + (lx * sin + ly * cos)
            });

            const p1 = trans(x1_loc, y1_loc);
            const p2 = trans(x2_loc, y2_loc);
            const p3 = trans(x3_loc, y3_loc);
            const p4 = trans(x4_loc, y4_loc);

            if (shapeBallastWidth > 0) {
                basePaths.push(`M ${p1.x} ${p1.y} L ${p2.x} ${p2.y} L ${p3.x} ${p3.y} L ${p4.x} ${p4.y} Z`);
            }

            updateBounds(p1.x, p1.y); updateBounds(p2.x, p2.y);
            updateBounds(p3.x, p3.y); updateBounds(p4.x, p4.y);

            if (displayText && !hasRenderedText) {
                textDataList.push({
                    text: displayText,
                    x: offX,
                    y: offY,
                    baseAngle: shapeAngle,
                    shapeType: 'rect'
                });
                hasRenderedText = true;
            }
        }
    });

    const width = (minX !== Infinity && maxX !== -Infinity) ? (maxX - minX) : 0;
    const height = (minY !== Infinity && maxY !== -Infinity) ? (maxY - minY) : 0;
    const geoCenterX = (minX !== Infinity && maxX !== -Infinity) ? minX + width / 2 : 0;
    const geoCenterY = (minY !== Infinity && maxY !== -Infinity) ? minY + height / 2 : 0;

    return {
        basePaths: basePaths,
        railPaths: railPaths,
        textDataList: textDataList,
        centerX: geoCenterX,
        centerY: geoCenterY
    };
}

/**
 * ノード定義に nodeOffsets (補正値) や dynamicType (可変レール長) が存在する場合、適用後の relX, relY, facingAngle を返すヘルパー関数
 * @param {Object} rail - Fabricオブジェクト
 * @param {Object} catalogNode - カタログ上のノード定義オブジェクト
 * @returns {{relX: number, relY: number, facingAngle: number}}
 */
function getEffectiveNodeDef(rail, catalogNode) {
    if (!catalogNode) return { relX: 0, relY: 0, facingAngle: 0 };
    
    let relX = catalogNode.relX || 0;
    let relY = catalogNode.relY || 0;
    let facingAngle = catalogNode.facingAngle || 0;

    const jointType = catalogNode.jointType || 'rail-end';

    // --- 1. 動的長さ（可変レール / フレキシブル端部）によるノード位置動的補正 ---
    if (rail && rail.customData) {
        const railType = rail.customData.railType;
        const isFlexibleStart = railType === 'flexible_start';
        const isFlexibleEnd = railType === 'flexible_end';
        
        const catalogItem = getRailCatalogItem(rail.customData.partId);
        
        if ((catalogItem && catalogItem.dynamicType === 'variable-straight') || isFlexibleStart || isFlexibleEnd) {
            let currentLength = (catalogItem && catalogItem.defaultLength) || 0;
            
            if (rail.customData.partOptions && typeof rail.customData.partOptions.length === 'number') {
                currentLength = rail.customData.partOptions.length;
            }

            const halfL = currentLength / 2;

            // startRail (または可変レールのNode 0) は左端 (-halfL)
            if (catalogNode.id === 0) relX = -halfL;
            // endRail (または可変レールのNode 1) は右端 (halfL)
            if (catalogNode.id === 1) relX = halfL;
        }
    }

    
    // --- 2. nodeOffsets (手動微調整) の適用 ---
    const nodeOffsets = rail && rail.customData.partOptions ? rail.customData.partOptions.nodeOffsets : null;

    if (jointType === 'rail-end' && nodeOffsets && catalogNode.id !== undefined) {
        const offset = nodeOffsets[catalogNode.id];
        if (offset) {
            const forward = offset.forward || 0;
            const sideways = offset.sideways || 0;
            const angleOffset = offset.angle || 0;

            facingAngle = (facingAngle - angleOffset) % 360;
            if (facingAngle < 0) facingAngle += 360;

            const rad = (catalogNode.facingAngle * Math.PI) / 180;
            relX += forward * Math.cos(rad) - sideways * Math.sin(rad);
            relY += forward * Math.sin(rad) + sideways * Math.cos(rad);
        }
    }

    return { relX, relY, facingAngle };
}

function getAbsoluteNodePos(rail) {
    if (!rail || !rail.customData) return [];
    
    // カタログからではなく customData.nodes を優先的に参照するように変更
    const nodesSource = rail.customData.nodes || getRailCatalogItem(rail.customData.partId)?.nodes || null;
    if (!nodesSource) return [];
    
    const cx = rail.customData.geoCenterX || 0;
    const cy = rail.customData.geoCenterY || 0;
    
    if (rail.group && rail.group.type === 'activeSelection') {
        const angleRad = (rail.angle * Math.PI) / 180;
        return nodesSource.map(node => {
            const effDef = getEffectiveNodeDef(rail, node);
            const lx = effDef.relX - cx;
            const ly = effDef.relY - cy;

            const localX = rail.left + (lx * Math.cos(angleRad) - ly * Math.sin(angleRad));
            const localY = rail.top  + (lx * Math.sin(angleRad) + ly * Math.cos(angleRad));
            const point = new fabric.Point(localX, localY);
            const absPoint = fabric.util.transformPoint(point, rail.group.calcTransformMatrix());
            const absAngle = (rail.group.angle + rail.angle + effDef.facingAngle) % 360;
            return { nodeId: node.id, x: absPoint.x, y: absPoint.y, angle: absAngle };
        });
    }

    const angleRad = (rail.angle * Math.PI) / 180;
    return nodesSource.map(node => {
        const effDef = getEffectiveNodeDef(rail, node);
        const lx = effDef.relX - cx;
        const ly = effDef.relY - cy;

        const absX = rail.left + (lx * Math.cos(angleRad) - ly * Math.sin(angleRad));
        const absY = rail.top  + (lx * Math.sin(angleRad) + ly * Math.cos(angleRad));
        const absAngle = (rail.angle + effDef.facingAngle) % 360;
        return { nodeId: node.id, x: absX, y: absY, angle: absAngle };
    });
}

/**
 * レールオブジェクトのカスタムデータおよびカタログデータから、仮想レールの特性を反映した実効カタログオブジェクトを取得
 * フレキシブルレールの端部仮想レールの場合は、バリアブル直線レール相当の疑似カタログ情報（単一ノード化）を構築して返却します。
 *
 * @param {fabric.Object} rail - 対象のFabricレールオブジェクト
 * @returns {Object} 判定および座標計算に使用する実効カタログオブジェクト
 */
function getEffectiveCatalogItem(rail) {
    // 必須引数およびプロパティの存在判定を行う (Fail-First原則)
    if (!rail || !rail.customData) {
        throw new TypeError("rail or rail.customData is required.");
    }
    const partId = rail.customData.partId;
    if (!partId) {
        throw new TypeError("rail.customData.partId is missing.");
    }

    const rawCatalog = getRailCatalogItem(partId);
    if (!rawCatalog) {
        throw new TypeError(`Catalog item not found for partId: ${partId}`);
    }

    const railType = rail.customData.railType;

    // フレキシブルレールの始点側仮想レールの場合は、ノード0のみを保持するバリアブル直線レールの疑似カタログを構築
    if (railType === "flexible_start") {
        const pseudoItem = JSON.parse(JSON.stringify(rawCatalog));
        pseudoItem.dynamicType = "variable-straight";
        if (Array.isArray(rawCatalog.nodes) && rawCatalog.nodes.length > 0) {
            pseudoItem.nodes = [rawCatalog.nodes[0]];
        } else {
            throw new TypeError("rawCatalog.nodes[0] is required for flexible_start.");
        }
        return pseudoItem;
    }

    // フレキシブルレールの終点側仮想レールの場合は、ノード1のみを保持するバリアブル直線レールの疑似カタログを構築
    if (railType === "flexible_end") {
        const pseudoItem = JSON.parse(JSON.stringify(rawCatalog));
        pseudoItem.dynamicType = "variable-straight";
        if (Array.isArray(rawCatalog.nodes) && rawCatalog.nodes.length > 1) {
            pseudoItem.nodes = [rawCatalog.nodes[1]];
        } else {
            throw new TypeError("rawCatalog.nodes[1] is required for flexible_end.");
        }
        return pseudoItem;
    }

    // 通常レールおよびその他の動的レールの場合はオリジナル定義をそのまま返却
    return rawCatalog;
}

/**
 * 指定された2つのレールおよび各ノードID同士が接続可能かを判定
 * 仮想レールの場合は実効カタログ情報（疑似カタログ）を参照してノード互換性を検証します。
 *
 * @param {fabric.Object} railA - 1つ目のレールオブジェクト
 * @param {number} nodeAId - 1つ目のレールのノードID
 * @param {fabric.Object} railB - 2つ目のレールオブジェクト
 * @param {number} nodeBId - 2つ目のレールのノードID
 * @returns {boolean} 接続可能であれば true、不可であれば false
 */
function canConnectNodes(railA, nodeAId, railB, nodeBId) {
    if (!railA || !railB || !railCatalog || !railCatalog.items) return false;

    // 仮想レール等の動的特性を考慮した実効カタログ定義を取得
    const catalogA = getEffectiveCatalogItem(railA);
    const catalogB = getEffectiveCatalogItem(railB);

    const nodeA = catalogA.nodes.find(n => n.id === nodeAId);
    const nodeB = catalogB.nodes.find(n => n.id === nodeBId);
    if (!nodeA || !nodeB) return false;

    return isJointCompatible(nodeA, catalogA, nodeB, catalogB);
}

function getMovedRailIds(target) {
    if (!target) return [];

    const items = target.type === 'activeSelection' ? target.getObjects() : [target];
    const movedIds = new Set();

    items.forEach(item => {
        if (!item || !item.customData) return;

        if (item.customData.railType === 'flexible_bridge') {
            const flexibleId = item.customData.flexibleId;
            const canvas = item.canvas || target.canvas;
            if (!flexibleId || !canvas) {
                throw new Error("[getMovedRailIds] Flexible bridge is missing its flexibleId or canvas.");
            }

            const flexibleParts = canvas.getObjects().filter(o =>
                o && o.customData && o.customData.flexibleId === flexibleId
            );
            const start = flexibleParts.find(o => o.customData.railType === 'flexible_start');
            const end = flexibleParts.find(o => o.customData.railType === 'flexible_end');
            if (!start || !end || !start.customData.instanceId || !end.customData.instanceId) {
                throw new Error(`[getMovedRailIds] Expected both endpoints for flexibleId: ${flexibleId}`);
            }
            movedIds.add(start.customData.instanceId);
            movedIds.add(end.customData.instanceId);
        } else if (item.customData.isRail && item.customData.instanceId) {
            movedIds.add(item.customData.instanceId);
        }
    });

    return [...movedIds];
}

/**
 * 2つの絶対座標ノードの位置および向き（対向角）が接続許容範囲内にあるか判定する
 * @param {Object} nodeA - ノードA (x, y, angle)
 * @param {Object} nodeB - ノードB (x, y, angle)
 * @param {number} maxDist - 許容最大距離 (px)
 * @param {number} maxAngleError - 許容最大角度誤差 (度)
 * @returns {boolean}
 */
function isNodePositionCompatible(nodeA, nodeB, maxDist = 8, maxAngleError = 10) {
    if (!nodeA || !nodeB) return false;

    const dist = Math.hypot(nodeA.x - nodeB.x, nodeA.y - nodeB.y);
    if (dist > maxDist) return false;

    let angleDiff = Math.abs((nodeA.angle - nodeB.angle) % 360);
    if (angleDiff > 180) angleDiff = 360 - angleDiff;

    const angleError = Math.abs(180 - angleDiff);

    return angleError <= maxAngleError;
}
