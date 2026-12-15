import { NextRequest, NextResponse } from 'next/server';
import { getGameDetails } from '@/lib/gameDetails';
import { prisma } from '@/lib/prisma';

export async function GET(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
    const { id } = await context.params;

    try {
        const gameDetails = await getGameDetails(id);
        return NextResponse.json(gameDetails);
    } catch (error) {
        if (error instanceof Error && error.message === 'Game not found') {
            return NextResponse.json({ error: 'Game not found' }, { status: 404 });
        }
        console.error('Failed to fetch game details:', error);
        return NextResponse.json({ error: 'Failed to fetch game details' }, { status: 500 });
    }
}

export async function DELETE(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
    const { id } = await context.params;

    const { password } = await req.json().catch(() => ({ password: undefined }));

    // Password comes from EdgeConfig `delete_password` ({ value }) or the DELETE_PASSWORD env var.
    const row = await prisma.edgeConfig.findFirst({ where: { key: 'delete_password' } });
    const configured =
        (row?.value as { value?: string } | null)?.value || process.env.DELETE_PASSWORD;

    if (!configured) {
        return NextResponse.json(
            { error: 'Deleting is disabled: no delete password is configured' },
            { status: 503 }
        );
    }

    if (password !== configured) {
        return NextResponse.json({ error: 'Invalid password' }, { status: 401 });
    }

    try {
        const replay = await prisma.replay.findUnique({
            where: { id },
            include: {
                blueTeam: {
                    include: {
                        players: true
                    }
                },
                orangeTeam: {
                    include: {
                        players: true
                    }
                }
            }
        });

        if (!replay) {
            return NextResponse.json({ error: 'Game not found' }, { status: 404 });
        }

        await prisma.$transaction(async (tx) => {
            if (replay.blueTeam) {
                await tx.player.deleteMany({
                    where: { teamId: replay.blueTeam.id }
                });
                await tx.team.delete({
                    where: { id: replay.blueTeam.id }
                });
            }

            if (replay.orangeTeam) {
                await tx.player.deleteMany({
                    where: { teamId: replay.orangeTeam.id }
                });
                await tx.team.delete({
                    where: { id: replay.orangeTeam.id }
                });
            }

            await tx.replay.delete({
                where: { id }
            });
        });

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Failed to delete game:', error);
        return NextResponse.json({ error: 'Failed to delete game' }, { status: 500 });
    }
}
