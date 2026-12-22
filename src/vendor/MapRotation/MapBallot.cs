namespace MapRotation;

internal sealed class MapBallot(int size)
{
    internal const int Seconds = 12;
    private readonly Dictionary<ulong, int> votes = new();
    internal bool Banning { get; private set; } = size >= 3;
    internal int Banned { get; private set; }
    internal bool Cast(ulong voter, int number)
    {
        if (number < 1 || number > size || number == Banned) return false;
        votes[voter] = number;
        return true;
    }
    internal int Count(int number) => votes.Values.Count(v => v == number);
    // Stable pool order breaks ties and supplies the fallback when nobody picks.
    internal int Winner() => Enumerable.Range(1, size).Where(n => n != Banned).OrderByDescending(Count).First();
    internal void EndBan()
    {
        if (!Banning) return;
        if (votes.Count > 0) Banned = Winner();
        votes.Clear();
        Banning = false;
    }
}

